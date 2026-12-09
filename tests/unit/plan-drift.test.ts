import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Fixture for scripts/check-plan-drift.mjs: the status board is the only place
// that states authorization, and index tables must not lag the status records.
// Table rows follow the real documents' formats.
const pointer = (prefix: string) =>
  `See the [status board](${prefix}plan/STATUS.md#authorization-and-next-step).`;

function consistentFiles() {
  return {
    "docs/plan/STATUS.md": [
      "# Plan status board",
      "",
      "## Authorization and next step",
      "",
      "- Authorized: milestones A and G. Next: G10.",
      "",
      "## Milestones",
      "",
      "| Milestone | State | Next step |",
      "| --- | --- | --- |",
      "| [A — Live connection](A-live-connection.md) | In progress | A3 |",
      "| [D — Backups](D-backups.md) | Not started | D1 |",
      "| [E — New servers](E-new-servers.md) | Not started | E1 |",
      "| [G — AI player harness](G-ai-player.md) | In progress | G10 |",
      "",
      "## Steps",
      "",
      "| Step | What | Depends on | State | Evidence / note |",
      "| --- | --- | --- | --- | --- |",
      "| A2 | Server helper | A1 | In progress | live |",
      "| A3 | Real controls | A2 | Not started | — |",
      "| G1 | Spike | G0 | Built | done |",
      "| G2 | Later | G1 | Not started | — |",
      "",
    ].join("\n"),
    "docs/MASTER_PLAN.md": [
      "# Master plan",
      "",
      "## Relationship to existing chapters",
      "",
      "| Plan step | Existing task it completes or reorders |",
      "| --- | --- |",
      "| A2–A3 | CL-F25-01 (node agent), CL-F2-02 (allowlist operations), CL-F3-01 (start/stop/restart) for the owned server |",
      "| D | CL-F2-03, CL-F2-04 |",
      "| E | CL-F25-03 to CL-F25-05 |",
      "| G2 | Chapter 04 (CL-04-02 to CL-04-03) |",
      "",
    ].join("\n"),
    "docs/plan/G-ai-player.md": [
      "| Step | What | Depends on | Maps to |",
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
      "Chapter 04 is authorized (dated history may say this).",
      "",
    ].join("\n"),
    "docs/delivery/backlog.md": [
      "# Backlog",
      "",
      pointer("../"),
      "",
      "| Task | Work item | Dependency | Size | State |",
      "| --- | --- | --- | --- | --- |",
      "| [CL-04-01](../chapters/04.md) | Spike | — | L | Carried by G1 |",
      "| [CL-04-02](../chapters/04.md) | Later | CL-04-01 | L | Not started |",
      "| [CL-04-03](../chapters/04.md) | Later | CL-04-02 | L | Not started |",
      "",
      "| Task | Work item | Severity | Owning phase/task | State |",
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
      "| Task | Work item | Dependency | State |",
      "| --- | --- | --- | --- |",
      "| [CL-F2-02](../chapters/F2.md) | Allowlist | CL-F2-01 | Carried by A2–A3 |",
      "| [CL-F2-04](../chapters/F2.md) | Acceptance | CL-F2-03 | Not started |",
      "| [CL-F25-04](../chapters/F25.md) | Wizard | CL-F25-03 | Not started |",
      "",
    ].join("\n"),
  };
}

type Files = ReturnType<typeof consistentFiles>;
type Path = keyof Files;

let root: string;

function replace(files: Files, path: Path, from: string, to: string) {
  expect(files[path], `${path} fixture contains ${from}`).toContain(from);
  files[path] = files[path].replace(from, to);
}

function run(files: Files) {
  rmSync(root, { recursive: true, force: true });
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  const result = spawnSync(
    process.execPath,
    [resolve("scripts/check-plan-drift.mjs"), root],
    { encoding: "utf8" },
  );
  return { status: result.status, stderr: result.stderr };
}

function expectFailure(files: Files, message: string) {
  const result = run(files);
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).toContain(message);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftlayer-plan-drift-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("plan drift check", () => {
  it("passes when every entry document defers to the status board", () => {
    const result = run(consistentFiles());
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("rejects a backlog task left Not started after a built plan step", () => {
    const files = consistentFiles();
    replace(
      files,
      "docs/delivery/backlog.md",
      "| L | Carried by G1 |",
      "| L | Not started |",
    );
    expectFailure(
      files,
      'CL-04-01 is "Not started" but status board G1 is "Built" (docs/plan/G-ai-player.md)',
    );
  });

  it("rejects a review follow-up still Planned after a status checkpoint", () => {
    const files = consistentFiles();
    replace(
      files,
      "docs/delivery/backlog.md",
      "| REV-04 | Freshness | High | F1 | Done |",
      "| REV-04 | Freshness | High | F1 | Planned |",
    );
    expectFailure(
      files,
      'REV-04 is "Planned" but docs/delivery/status.md heading',
    );
  });

  it("rejects a track task left Not started when a status heading names it", () => {
    const files = consistentFiles();
    files["docs/delivery/status.md"] +=
      "\n## CL-F2-04 checkpoint A — acceptance plan\n";
    expectFailure(files, "docs/delivery/minecraft-track.md:8: CL-F2-04");
  });

  describe("master plan relationship table", () => {
    it("rejects a task the A2–A3 range carries while A2 is in progress", () => {
      const files = consistentFiles();
      replace(
        files,
        "docs/delivery/minecraft-track.md",
        "| CL-F2-01 | Carried by A2–A3 |",
        "| CL-F2-01 | Not started |",
      );
      expectFailure(
        files,
        'CL-F2-02 is "Not started" but status board A2 is "In progress" (docs/MASTER_PLAN.md)',
      );
    });

    it("resolves a milestone letter to the milestone state", () => {
      const files = consistentFiles();
      replace(
        files,
        "docs/plan/STATUS.md",
        "| [D — Backups](D-backups.md) | Not started |",
        "| [D — Backups](D-backups.md) | In progress |",
      );
      expectFailure(
        files,
        'CL-F2-04 is "Not started" but status board D is "In progress"',
      );
    });

    it("expands task ranges such as CL-F25-03 to CL-F25-05", () => {
      const files = consistentFiles();
      replace(
        files,
        "docs/plan/STATUS.md",
        "| [E — New servers](E-new-servers.md) | Not started |",
        "| [E — New servers](E-new-servers.md) | Built |",
      );
      expectFailure(
        files,
        'CL-F25-04 is "Not started" but status board E is "Built"',
      );
    });

    it("does not count a mapped range whose steps have not started", () => {
      const files = consistentFiles();
      // G2 is Not started on the board, so CL-04-02/03 may stay Not started.
      const result = run(files);
      expect(result.stderr).not.toContain("CL-04-03");
      expect(result.status).toBe(0);
    });
  });

  describe("table formatting", () => {
    for (const [name, row] of [
      ["no spaces", "|G1|Spike|G0|Built|done|"],
      ["uneven spaces", "|G1 |  Spike|G0   | Built |done|"],
      ["indented", "  | G1 | Spike | G0 | Built | done |"],
      ["bold step", "| **G1** | Spike | G0 | Built | done |"],
      ["no outer pipes", "G1 | Spike | G0 | Built | done"],
    ] as const) {
      it(`reads a board step row with ${name}`, () => {
        const files = consistentFiles();
        replace(
          files,
          "docs/plan/STATUS.md",
          "| G1 | Spike | G0 | Built | done |",
          row,
        );
        replace(
          files,
          "docs/delivery/backlog.md",
          "| L | Carried by G1 |",
          "| L | Not started |",
        );
        expectFailure(
          files,
          'CL-04-01 is "Not started" but status board G1 is "Built"',
        );
      });
    }

    it("reads task, plan and separator rows with valid spacing variants", () => {
      const files = consistentFiles();
      replace(
        files,
        "docs/delivery/backlog.md",
        "| [CL-04-01](../chapters/04.md) | Spike | — | L | Carried by G1 |",
        "|[CL-04-01](../chapters/04.md)|Spike|—|L|Not started|",
      );
      replace(
        files,
        "docs/plan/G-ai-player.md",
        "| **G1** | Spike | G0 | CL-04-01 |",
        "|**G1**|Spike|G0|CL-04-01|",
      );
      replace(
        files,
        "docs/plan/G-ai-player.md",
        "| --- | --- | --- | --- |",
        "|:---|:---:|---:|-|",
      );
      expectFailure(
        files,
        'CL-04-01 is "Not started" but status board G1 is "Built"',
      );
    });
  });

  describe("fails closed on rows it cannot read", () => {
    const cases: [string, Path, string, string, string][] = [
      [
        "an unreadable step label",
        "docs/plan/STATUS.md",
        "| G1 | Spike |",
        "| G 1 | Spike |",
        'cannot read step row (label "G 1"',
      ],
      [
        "an unknown step state",
        "docs/plan/STATUS.md",
        "| G0 | Built | done |",
        "| G0 | Finished | done |",
        'state "Finished"',
      ],
      [
        "a relationship step missing from the board",
        "docs/MASTER_PLAN.md",
        "| D | CL-F2-03, CL-F2-04 |",
        "| Z9 | CL-F2-03, CL-F2-04 |",
        'cannot resolve plan step "Z9"',
      ],
      [
        "a missing relationship table",
        "docs/MASTER_PLAN.md",
        "## Relationship to existing chapters",
        "## Something else",
        'no readable "Relationship to existing chapters" table',
      ],
      [
        "a malformed task ID",
        "docs/delivery/backlog.md",
        "| REV-05 | Grants |",
        "| REV-5 | Grants |",
        'cannot read task row "REV-5"',
      ],
      [
        "a task row with a missing cell",
        "docs/delivery/minecraft-track.md",
        "| Wizard | CL-F25-03 | Not started |",
        "| Wizard | Not started |",
        'cannot read task row "[CL-F25-04]',
      ],
      [
        "a missing Milestones table",
        "docs/plan/STATUS.md",
        "| Milestone | State | Next step |",
        "| Phase | State | Next step |",
        "no readable Milestones table",
      ],
    ];
    for (const [name, path, from, to, message] of cases) {
      it(`reports ${name}`, () => {
        const files = consistentFiles();
        replace(files, path, from, to);
        expectFailure(files, message);
      });
    }
  });

  describe("fails closed on renamed table headers", () => {
    // Each rename used to make the check skip the table without an error, so
    // a stale task state in it would have gone unreported.
    const cases: [string, Path, string, string, string][] = [
      [
        "a backlog State column renamed to Status",
        "docs/delivery/backlog.md",
        "| Task | Work item | Dependency | Size | State |",
        "| Task | Work item | Dependency | Size | Status |",
        'docs/delivery/backlog.md:5: task table header "task | work item | dependency | size | status"',
      ],
      [
        "a backlog Task column renamed to ID",
        "docs/delivery/backlog.md",
        "| Task | Work item | Dependency | Size | State |",
        "| ID | Work item | Dependency | Size | State |",
        "docs/delivery/backlog.md:5: task table header",
      ],
      [
        "a track State column renamed",
        "docs/delivery/minecraft-track.md",
        "| Task | Work item | Dependency | State |",
        "| Task | Work item | Dependency | Progress |",
        "docs/delivery/minecraft-track.md:5: task table header",
      ],
      [
        "a plan Maps to column renamed",
        "docs/plan/G-ai-player.md",
        "| Step | What | Depends on | Maps to |",
        "| Step | What | Depends on | Tasks |",
        'docs/plan/G-ai-player.md:1: step table header "step | what | depends on | tasks"',
      ],
      [
        "a plan Step column renamed",
        "docs/plan/G-ai-player.md",
        "| Step | What | Depends on | Maps to |",
        "| ID | What | Depends on | Maps to |",
        "docs/plan/G-ai-player.md:1: step table header",
      ],
      [
        "a board Steps State column renamed",
        "docs/plan/STATUS.md",
        "| Step | What | Depends on | State | Evidence / note |",
        "| Step | What | Depends on | Status | Evidence / note |",
        'docs/plan/STATUS.md:18: step table header "step | what | depends on | status | evidence / note"',
      ],
      [
        "a board Milestone column renamed",
        "docs/plan/STATUS.md",
        "| Milestone | State | Next step |",
        "| Phase | State | Next step |",
        "docs/plan/STATUS.md:9: milestone table header",
      ],
    ];
    for (const [name, path, from, to, message] of cases) {
      it(`reports ${name}`, () => {
        const files = consistentFiles();
        replace(files, path, from, to);
        expectFailure(files, message);
      });
    }

    // Plan tables may label steps with ranges; detection must accept the same
    // step references the mapping reader does.
    const rangeLabels = (files: Files) => {
      replace(files, "docs/plan/G-ai-player.md", "| **G1** |", "| **G1–G1** |");
      replace(files, "docs/plan/G-ai-player.md", "| **G2** |", "| G2 to G2 |");
    };

    it("maps a plan table that labels steps with ranges", () => {
      const files = consistentFiles();
      rangeLabels(files);
      replace(
        files,
        "docs/delivery/backlog.md",
        "| L | Carried by G1 |",
        "| L | Not started |",
      );
      expectFailure(
        files,
        'CL-04-01 is "Not started" but status board G1 is "Built" (docs/plan/G-ai-player.md)',
      );
    });

    it("reports a renamed Maps to column on a range-labelled plan table", () => {
      const files = consistentFiles();
      rangeLabels(files);
      replace(
        files,
        "docs/plan/G-ai-player.md",
        "| Step | What | Depends on | Maps to |",
        "| Step | What | Depends on | Tasks |",
      );
      expectFailure(
        files,
        'docs/plan/G-ai-player.md:1: step table header "step | what | depends on | tasks"',
      );
    });
  });

  describe("authorization statements", () => {
    it("rejects authorization restated outside the status board", () => {
      for (const [path, sentence] of [
        ["README.md", "F2/F2.5/F3 local capability development is authorized."],
        ["docs/delivery/minecraft-track.md", "CL-03-07 is still authorized."],
        ["docs/delivery/roadmap.md", "The next authorized task is CL-03-07."],
        ["docs/README.md", "F2 is now locally authorized."],
        [
          "README.md",
          "Chapter 05 is not authorized, but Chapter 04 is authorized.",
        ],
        ["README.md", "Chapter 04 has been authorized."],
        ["docs/README.md", "F2 and F3 have now been authorised."],
        [
          "docs/delivery/minecraft-track.md",
          "CL-04-02 has already been authorized.",
        ],
        ["docs/delivery/roadmap.md", "Milestone G became authorized today."],
        ["docs/README.md", "Chapter 04 is currently authorized."],
      ] as const) {
        const files = consistentFiles();
        files[path] += `\n${sentence}\n`;
        expectFailure(files, `${path}:`);
        expect(run(files).stderr).toContain("restates authorization");
      }
    });

    it("allows explicit restrictions and negative statements", () => {
      const files = consistentFiles();
      files["README.md"] += [
        "",
        "Chapter 05 is not authorized.",
        "Chapters 06–11 are not yet authorized.",
        "Cloud work is never authorized in this repository.",
        "Chapter 06 has not been authorized.",
        "Chapter 07 has not yet been authorized.",
        "The dashboard has a list of authorized users.",
        "Adults have authorized access to backups.",
        "",
      ].join("\n");
      const result = run(files);
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
    });
  });

  it("requires each entry document to link to the status board", () => {
    const files = consistentFiles();
    replace(
      files,
      "docs/delivery/backlog.md",
      pointer("../"),
      "See current status.",
    );
    expectFailure(
      files,
      "docs/delivery/backlog.md: must link to docs/plan/STATUS.md",
    );
  });

  it("requires the status board to carry the authorization section", () => {
    const files = consistentFiles();
    replace(
      files,
      "docs/plan/STATUS.md",
      "## Authorization and next step",
      "## Notes",
    );
    expectFailure(files, 'missing "## Authorization and next step" section');
  });
});
