import { AuthError, type IdentityService } from "@craftlayer/auth";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

const origin = "http://127.0.0.1:3000";
const webContainer = "172.18.0.5";

/** A fake identity service whose password-reset limit is one request per source per test. */
function limitedAuth() {
  const sources: string[] = [];
  const auth = {
    verifyCsrf: () => true,
    recordDenied: async () => {},
    requestPasswordReset: async (_login: string, source: string) => {
      if (sources.includes(source))
        throw new AuthError(429, "RATE_LIMITED", "Try again later.");
      sources.push(source);
      return { accepted: true, message: "Instructions may follow." };
    },
  } as unknown as IdentityService;
  return { auth, sources };
}

async function reset(
  app: Awaited<ReturnType<typeof buildApp>>,
  remoteAddress: string,
  forwarded?: string,
) {
  return app.inject({
    method: "POST",
    url: "/api/v1/auth/password-reset/request",
    remoteAddress,
    headers: {
      origin,
      ...(forwarded ? { "x-forwarded-for": forwarded } : {}),
    },
    payload: { login: "adult" },
  });
}

describe("client address resolution behind the web proxy", () => {
  it("ignores X-Forwarded-For when no proxy is trusted (the default)", async () => {
    const { auth, sources } = limitedAuth();
    const app = await buildApp({ readiness: async () => true, auth });
    try {
      expect((await reset(app, webContainer, "198.51.100.1")).statusCode).toBe(
        200,
      );
      expect((await reset(app, webContainer, "198.51.100.2")).statusCode).toBe(
        429,
      );
      expect(sources).toEqual([webContainer]);
    } finally {
      await app.close();
    }
  });

  it("gives two forwarded clients independent rate-limit buckets", async () => {
    const { auth, sources } = limitedAuth();
    const app = await buildApp({
      readiness: async () => true,
      auth,
      trustProxy: ["172.16.0.0/12"],
    });
    try {
      expect((await reset(app, webContainer, "198.51.100.1")).statusCode).toBe(
        200,
      );
      expect((await reset(app, webContainer, "198.51.100.2")).statusCode).toBe(
        200,
      );
      expect((await reset(app, webContainer, "198.51.100.1")).statusCode).toBe(
        429,
      );
      expect(sources).toEqual(["198.51.100.1", "198.51.100.2"]);
    } finally {
      await app.close();
    }
  });

  it("does not let an untrusted direct caller choose its address", async () => {
    const { auth, sources } = limitedAuth();
    const app = await buildApp({
      readiness: async () => true,
      auth,
      trustProxy: ["172.16.0.0/12"],
    });
    try {
      expect((await reset(app, "203.0.113.7", "198.51.100.1")).statusCode).toBe(
        200,
      );
      expect((await reset(app, "203.0.113.7", "198.51.100.2")).statusCode).toBe(
        429,
      );
      expect(sources).toEqual(["203.0.113.7"]);
    } finally {
      await app.close();
    }
  });

  it("uses only the entry the edge added, not addresses a client prepended", async () => {
    const { auth, sources } = limitedAuth();
    const app = await buildApp({
      readiness: async () => true,
      auth,
      trustProxy: ["172.16.0.0/12"],
    });
    try {
      expect(
        (await reset(app, webContainer, "10.0.0.1, 198.51.100.1")).statusCode,
      ).toBe(200);
      expect(
        (await reset(app, webContainer, "10.0.0.2, 198.51.100.1")).statusCode,
      ).toBe(429);
      expect(sources).toEqual(["198.51.100.1"]);
    } finally {
      await app.close();
    }
  });

  it("refuses a malformed forwarded address from the trusted proxy", async () => {
    const { auth, sources } = limitedAuth();
    const app = await buildApp({
      readiness: async () => true,
      auth,
      trustProxy: ["172.16.0.0/12"],
    });
    try {
      const response = await reset(app, webContainer, "not-an-address");
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("CLIENT_ADDRESS_INVALID");
      expect(sources).toEqual([]);
    } finally {
      await app.close();
    }
  });
});
