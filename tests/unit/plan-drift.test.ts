import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Fixture for scripts/check-plan-drift.mjs: the status board is the only place that
// states authorization, and index tables must not lag the status records.
const board = [
  "# Plan status board",
  "",
  "## Authorization and next step",
  "",
  "- Authorized: milestone G. Next: G10.",
  "",
  "## Steps",
  "",
  "| Step | What | Depends on | State | Evidence |",
  "| --- | --- | --- | --- | --- |",
  "| G1 | Spike | G0 | Built | done |",
  "| G2 | Later | G1 | Not started | — |",
  "",
].join("\n");

const pointer = (prefix: string) =>
  `See the [status board](${prefix}plan/STATUS.md#authorization-and-next-step).`;

function consistentFiles() {
  return {
    "docs/plan/STATUS.md": board,
    "docs/plan/G-ai-player.md": [
      "| Step | Work | Depends on | Tasks |",
      "| --- | --- | --- | --- |",
      "| **G1** | Spike | G0 | CL-04-01 |",
      "| **G2** | Later | G1 | CL-04-02 |",
      "",
    ].join("\n"),
    "README.md": `# Project\n\n${pointer("docs/")}\n`,
    "docs/README.md": `# Docs\n\n${pointer("")}\n`,
    "docs/delivery/roadmap.md": `# Roadmap\n\n${pointer("../")}\n`,
    "docs/delivery/status.md": [
      "# Current delivery status",
      "",
      pointer("../"),
      "",
      "## REV-04 checkpoint — truthful freshness",
      "",
      "Chapter 04 is not authorized (history may say this).",
      "",
    ].join("\n"),
    "docs/delivery/backlog.md": [
      "# Backlog",
      "",
      pointer("../"),
      "",
      "| Task | Work | Dependency | Size | State |",
      "| --- | --- | --- | --- | --- |",
      "| [CL-04-01](../chapters/04.md) | Spike | — | L | Carried by G1 |",
      "| [CL-04-02](../chapters/04.md) | Later | CL-04-01 | L | Not started |",
      "",
      "| Task | Work | Severity | Owner | State |",
      "| --- | --- | --- | --- | --- |",
      "| REV-04 | Freshness | High | F1 | Done |",
      "| REV-05 | Grants | Medium | 01 | Planned |",
      "",
      "## Checkpoint notes (historical)",
      "",
      "CL-03-07 is still authorized as the next authorized task.",
      "",
    ].join("\n"),
    "docs/delivery/minecraft-track.md": [
      "# Track",
      "",
      pointer("../"),
      "",
      "| Task | Work | Dependency | State |",
      "| --- | --- | --- | --- |",
      "| [CL-F2-02](../chapters/F2.md) | Allowlist | CL-F2-01 | Not started |",
      "",
    ].join("\n"),
  };
}

let root: string;

function write(files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

function run() {
  const result = spawnSync(
    process.execPath,
    [resolve("scripts/check-plan-drift.mjs"), root],
    { encoding: "utf8" },
  );
  return { status: result.status, stderr: result.stderr };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftlayer-plan-drift-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("plan drift check", () => {
  it("passes when every entry document defers to the status board", () => {
    write(consistentFiles());
    const result = run();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("rejects a backlog task left Not started after status records work on it", () => {
    const files = consistentFiles();
    files["docs/delivery/backlog.md"] = files[
      "docs/delivery/backlog.md"
    ].replace("| L | Carried by G1 |", "| L | Not started |");
    write(files);
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'CL-04-01 is "Not started" but status board step G1 is "Built"',
    );
  });

  it("rejects a review follow-up still Planned after a status checkpoint for it", () => {
    const files = consistentFiles();
    files["docs/delivery/backlog.md"] = files[
      "docs/delivery/backlog.md"
    ].replace(
      "| REV-04 | Freshness | High | F1 | Done |",
      "| REV-04 | Freshness | High | F1 | Planned |",
    );
    write(files);
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'REV-04 is "Planned" but docs/delivery/status.md heading',
    );
  });

  it("rejects a track task left Not started when a status heading names it", () => {
    const files = consistentFiles();
    files["docs/delivery/status.md"] +=
      "\n## CL-F2-02 checkpoint A — allowlist intake\n";
    write(files);
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "docs/delivery/minecraft-track.md:7: CL-F2-02",
    );
  });

  it("rejects authorization restated outside the status board", () => {
    for (const [path, sentence] of [
      ["README.md", "F2/F2.5/F3 local capability development is authorized."],
      ["docs/delivery/minecraft-track.md", "CL-03-07 is still authorized."],
      ["docs/delivery/roadmap.md", "The next authorized task is CL-03-07."],
      ["docs/README.md", "F2 is now locally authorized."],
    ] as const) {
      const files = consistentFiles();
      files[path] += `\n${sentence}\n`;
      write(files);
      const result = run();
      expect(result.status, path).toBe(1);
      expect(result.stderr).toContain(`${path}:`);
      expect(result.stderr).toContain("restates authorization");
    }
  });

  it("requires each entry document to link to the status board", () => {
    const files = consistentFiles();
    files["docs/delivery/backlog.md"] = files[
      "docs/delivery/backlog.md"
    ].replace(pointer("../"), "See current status.");
    write(files);
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "docs/delivery/backlog.md: must link to docs/plan/STATUS.md",
    );
  });

  it("requires the status board to carry the authorization section", () => {
    const files = consistentFiles();
    files["docs/plan/STATUS.md"] = board.replace(
      "## Authorization and next step",
      "## Notes",
    );
    write(files);
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'missing "## Authorization and next step" section',
    );
  });
});
