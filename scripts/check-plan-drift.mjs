// Reject drift between the status board and the documents that index work.
//
// The status board (docs/plan/STATUS.md) is the one place that states what is
// authorized and what comes next. Other entry documents link to it instead of
// restating authorization, and their task tables must not call a task
// "Not started" or "Planned" when the status records say work on it exists.
//
// Usage: node scripts/check-plan-drift.mjs [repository root]
// scripts/check-docs.py runs it on every `pnpm docs:check`. No dependencies.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BOARD = "docs/plan/STATUS.md";
const DELIVERY_STATUS = "docs/delivery/status.md";
const BACKLOG = "docs/delivery/backlog.md";
const TRACK = "docs/delivery/minecraft-track.md";
// Entry documents that must point at the board for authorization state.
const POINTER_FILES = [
  "README.md",
  "docs/README.md",
  BACKLOG,
  TRACK,
  DELIVERY_STATUS,
  "docs/delivery/roadmap.md",
];
// Of those, the ones that must not restate current authorization themselves.
// delivery/status.md is dated checkpoint history and may quote past decisions.
const NO_RESTATEMENT_FILES = POINTER_FILES.filter(
  (path) => path !== DELIVERY_STATUS,
);
const BOARD_SECTION = "## Authorization and next step";
const RESTATEMENTS = [
  /\b(?:is|are|remains?|still|now|already)\s+(?:[\w-]+\s+){0,2}authori[sz]ed\b/i,
  /\bnext\s+authori[sz]ed\b/i,
];
const TASK_ID = /\b(CL-(?:\d{2}|F\d+)-\d{2}|REV-\d{2})\b/g;
const LINK = /\[[^\]\n]*\]\(([^)\s]+)\)/g;
const STALE_STATES = ["Not started", "Planned"];
// Status-board step states that mean work exists (see docs/plan/RUNNING.md).
const PROGRESSED_STEP_STATES = new Set(["In progress", "Built", "Done"]);

const cells = (line) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

const taskIds = (text) => [...text.matchAll(TASK_ID)].map((match) => match[1]);

function read(root, relative, errors) {
  const path = join(root, relative);
  if (!existsSync(path)) {
    errors.push(`${relative}: missing`);
    return "";
  }
  return readFileSync(path, "utf8");
}

// Lines outside sections whose heading marks them historical, with numbers.
function currentLines(content) {
  const lines = [];
  let historical = false;
  content.split("\n").forEach((line, index) => {
    if (line.startsWith("## ")) {
      historical = line.toLowerCase().includes("historical");
    }
    if (!historical) lines.push([index + 1, line]);
  });
  return lines;
}

function linksToBoard(root, relative, content) {
  const board = resolve(root, BOARD);
  for (const match of content.matchAll(LINK)) {
    const destination = match[1].split("#", 1)[0];
    if (
      destination &&
      resolve(dirname(join(root, relative)), destination) === board
    ) {
      return true;
    }
  }
  return false;
}

// Map task ID -> where the status records say work on it exists.
function progressedTasks(root, errors) {
  const progressed = new Map();
  for (const line of read(root, DELIVERY_STATUS, errors).split("\n")) {
    if (!line.startsWith("## ")) continue;
    for (const task of taskIds(line)) {
      if (!progressed.has(task)) {
        progressed.set(
          task,
          `${DELIVERY_STATUS} heading "${line.slice(3).trim()}"`,
        );
      }
    }
  }
  const stepStates = new Map();
  for (const line of read(root, BOARD, errors).split("\n")) {
    if (/^\| [A-Z]\d+ \|/.test(line)) {
      const row = cells(line);
      if (row.length >= 4) stepStates.set(row[0], row[3]);
    }
  }
  const planDirectory = join(root, "docs/plan");
  const plans = existsSync(planDirectory)
    ? readdirSync(planDirectory)
        .filter((name) => name.endsWith(".md") && name !== "STATUS.md")
        .sort()
    : [];
  for (const name of plans) {
    for (const line of readFileSync(join(planDirectory, name), "utf8").split(
      "\n",
    )) {
      const match = /^\| \*\*([A-Z]\d+)\*\* \|/.exec(line);
      if (!match) continue;
      const step = match[1];
      const state = stepStates.get(step);
      if (!PROGRESSED_STEP_STATES.has(state)) continue;
      for (const task of taskIds(cells(line).at(-1))) {
        if (!progressed.has(task)) {
          progressed.set(task, `status board step ${step} is "${state}"`);
        }
      }
    }
  }
  return progressed;
}

function taskStates(content) {
  const rows = [];
  content.split("\n").forEach((line, index) => {
    if (!line.startsWith("| ")) return;
    const row = cells(line);
    const task = /^\[?(CL-(?:\d{2}|F\d+)-\d{2}|REV-\d{2})\b/.exec(row[0]);
    if (task && row.length >= 3) rows.push([index + 1, task[1], row.at(-1)]);
  });
  return rows;
}

export function check(root) {
  const errors = [];
  const board = read(root, BOARD, errors);
  if (board && !board.includes(BOARD_SECTION)) {
    errors.push(`${BOARD}: missing "${BOARD_SECTION}" section`);
  }
  for (const relative of POINTER_FILES) {
    const content = read(root, relative, errors);
    if (content && !linksToBoard(root, relative, content)) {
      errors.push(
        `${relative}: must link to ${BOARD} for authorization and next step`,
      );
    }
    if (!NO_RESTATEMENT_FILES.includes(relative)) continue;
    for (const [number, line] of currentLines(content)) {
      for (const pattern of RESTATEMENTS) {
        const match = pattern.exec(line);
        if (match) {
          errors.push(
            `${relative}:${number}: restates authorization ("${match[0]}"); link to ${BOARD} instead`,
          );
        }
      }
    }
  }
  const progressed = progressedTasks(root, errors);
  for (const relative of [BACKLOG, TRACK]) {
    for (const [number, task, state] of taskStates(
      read(root, relative, errors),
    )) {
      if (
        progressed.has(task) &&
        STALE_STATES.some((stale) => state.startsWith(stale))
      ) {
        errors.push(
          `${relative}:${number}: ${task} is "${state}" but ${progressed.get(task)}`,
        );
      }
    }
  }
  return errors;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = resolve(
    process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), ".."),
  );
  const errors = check(root);
  for (const error of errors) console.error(`ERROR: ${error}`);
  console.log(`Plan drift: ${errors.length ? "FAIL" : "PASS"}`);
  process.exitCode = errors.length ? 1 : 0;
}
