// Reject drift between the status board and the documents that index work.
//
// The status board (docs/plan/STATUS.md) is the one place that states what is
// authorized and what comes next. Other entry documents link to it instead of
// restating authorization, and their task tables must not call a task
// "Not started" or "Planned" when the status records say work on it exists.
//
// Work on a task "exists" when a docs/delivery/status.md heading names it, or
// when a status-board step or milestone that is In progress, Built or Done
// carries it: through the master plan's relationship table or a step-to-task
// column ("Maps to") in docs/plan/*.md.
//
// The check fails closed: a required table that is missing, a row in it that
// cannot be read, or a table whose rows are tasks or plan steps but whose
// header was renamed, is an error rather than silently skipped.
//
// Usage: node scripts/check-plan-drift.mjs [repository root]
// scripts/check-docs.py runs it on every `pnpm docs:check`. No dependencies.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BOARD = "docs/plan/STATUS.md";
const MASTER_PLAN = "docs/MASTER_PLAN.md";
const RELATIONSHIP_SECTION = "Relationship to existing chapters";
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
// A present-tense or present-perfect grant ("is now authorized", "has been
// authorized", "next authorized task").
// Negated restrictions ("is not authorized", "are not yet authorized") are
// allowed: stating a gate clearly is not a restatement of authorization.
const RESTATEMENTS = [
  /\b(?:is|are|remains?|still|now|already|currently|becomes?|became)\s+((?:[\w-]+\s+){0,2})authori[sz]ed\b/gi,
  // Present perfect needs "been", so "has a list of authorized users" is not
  // a grant.
  /\b(?:has|have)\s+((?:[\w-]+\s+){0,2}been\s+(?:[\w-]+\s+)?)authori[sz]ed\b/gi,
  /\bnext\s+()authori[sz]ed\b/gi,
];
const NEGATION = /\b(?:not|never|no)\b/i;
const ID = String.raw`CL-(?:\d{2}|F\d+)-\d{2}|REV-\d{2}`;
const TASK_ID = new RegExp(String.raw`\b(${ID})\b`, "g");
const TASK_CELL = new RegExp(String.raw`^\[?(${ID})\]?(?:\(|$)`);
const TASK_RANGE = new RegExp(
  String.raw`\b(${ID})\s*(?:to|–|—|-)\s*(${ID})\b`,
  "g",
);
const LINK = /\[[^\]\n]*\]\(([^)\s]+)\)/g;
const STALE_STATES = ["Not started", "Planned"];
// Status-board states (docs/plan/RUNNING.md); the last three mean work exists.
const BOARD_STATES = new Set([
  "Not started",
  "Needs decision",
  "Blocked",
  "In progress",
  "Built",
  "Done",
]);
const PROGRESSED_STATES = new Set(["In progress", "Built", "Done"]);

const plain = (text) => text.replace(/\*\*|__|`/g, "").trim();

// Split a Markdown table line on unescaped pipes, tolerating any spacing.
function splitRow(line) {
  const trimmed = line.trim();
  const cells = trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim());
  if (trimmed.startsWith("|")) cells.shift();
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) cells.pop();
  return cells;
}

const isSeparator = (cells) =>
  cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell));

// Every Markdown table with its section heading, header and numbered rows.
function tables(content) {
  const found = [];
  const lines = content.split("\n");
  let section = "";
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) section = heading[1].trim();
    if (!line.includes("|")) continue;
    const next = lines[index + 1] ?? "";
    if (!next.includes("|") || !isSeparator(splitRow(next))) continue;
    const table = {
      section,
      line: index + 1,
      header: splitRow(line).map((cell) => plain(cell).toLowerCase()),
      rows: [],
    };
    index += 2;
    // GFM rows may omit outer pipes; a table ends at a blank or pipe-less line.
    while (
      index < lines.length &&
      lines[index].trim() !== "" &&
      lines[index].includes("|")
    ) {
      table.rows.push({ line: index + 1, cells: splitRow(lines[index]) });
      index += 1;
    }
    index -= 1;
    found.push(table);
  }
  return found;
}

const column = (table, name) => table.header.indexOf(name);

const STEP_LABEL = /^([A-Z]\d+)$/;
// Any step reference a mapping table may use: "D", "G1", "A2–A3", "G1 to G4".
const STEP_REFERENCE =
  /^([A-Z])(?:(\d+)(?:\s*(?:–|—|-|to)\s*([A-Z])?(\d+))?)?$/;
const MILESTONE_LABEL = /^\[?([A-Z])\s*(?:—|–|-|\]|$)/;
const firstCells = (table) =>
  table.rows.map(({ cells }) => plain(cells[0] ?? ""));
const describeHeader = (table) => table.header.join(" | ");

// Task IDs in a cell, expanding "CL-04-01 to CL-04-07" style ranges.
function taskIds(text) {
  const ids = new Set();
  for (const match of text.matchAll(TASK_RANGE)) {
    const [from, to] = [match[1], match[2]];
    const prefix = from.slice(0, from.lastIndexOf("-") + 1);
    if (to.startsWith(prefix)) {
      const start = Number(from.slice(prefix.length));
      const end = Number(to.slice(prefix.length));
      for (let number = start; number <= end; number += 1) {
        ids.add(`${prefix}${String(number).padStart(2, "0")}`);
      }
    }
  }
  for (const match of text.matchAll(TASK_ID)) ids.add(match[1]);
  return [...ids];
}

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
    if (/^##\s/.test(line)) {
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

// Step and milestone states from the board. Unreadable rows are errors.
function boardStates(content, errors) {
  const steps = new Map();
  const milestones = new Map();
  for (const table of tables(content)) {
    const state = column(table, "state");
    const kind =
      column(table, "step") === 0
        ? "step"
        : column(table, "milestone") === 0
          ? "milestone"
          : null;
    if (!kind || state < 0) {
      // Rows that read as steps or milestones under a renamed header would
      // otherwise drop out of the check without notice.
      const labels = firstCells(table);
      const looksLike = labels.some((label) => STEP_LABEL.test(label))
        ? "step"
        : labels.some((label) => MILESTONE_LABEL.test(label))
          ? "milestone"
          : null;
      if (kind || looksLike) {
        errors.push(
          `${BOARD}:${table.line}: ${kind ?? looksLike} table header "${describeHeader(table)}" must start with "${kind ?? looksLike}" and have a "State" column`,
        );
      }
      continue;
    }
    for (const { line, cells } of table.rows) {
      const label = plain(cells[0] ?? "");
      const id =
        kind === "step"
          ? STEP_LABEL.exec(label)?.[1]
          : MILESTONE_LABEL.exec(label)?.[1];
      const value = plain(cells[state] ?? "");
      if (!id || !BOARD_STATES.has(value)) {
        errors.push(
          `${BOARD}:${line}: cannot read ${kind} row (label "${label}", state "${value}")`,
        );
        continue;
      }
      (kind === "step" ? steps : milestones).set(id, value);
    }
  }
  if (steps.size === 0) errors.push(`${BOARD}: no readable Steps table`);
  if (milestones.size === 0) {
    errors.push(`${BOARD}: no readable Milestones table`);
  }
  return { steps, milestones };
}

// Board states a step reference covers: "G1", "A2–A3" or milestone "D".
function referencedStates(reference, board) {
  const label = plain(reference);
  const range = STEP_REFERENCE.exec(label);
  if (!range) return null;
  if (!range[2]) {
    const state = board.milestones.get(range[1]);
    return state ? [[label, state]] : null;
  }
  if (range[3] && range[3] !== range[1]) return null;
  const states = [];
  for (
    let number = Number(range[2]);
    number <= Number(range[4] ?? range[2]);
    number += 1
  ) {
    const step = `${range[1]}${number}`;
    const state = board.steps.get(step);
    if (!state) return null;
    states.push([step, state]);
  }
  return states;
}

// Map task ID -> where the status records say work on it exists.
function progressedTasks(root, errors) {
  const progressed = new Map();
  const note = (task, where) => {
    if (!progressed.has(task)) progressed.set(task, where);
  };
  for (const line of read(root, DELIVERY_STATUS, errors).split("\n")) {
    const heading = /^##\s+(.*)$/.exec(line);
    if (!heading) continue;
    for (const task of taskIds(heading[1])) {
      note(task, `${DELIVERY_STATUS} heading "${heading[1].trim()}"`);
    }
  }
  const board = boardStates(read(root, BOARD, errors), errors);
  const mapping = (relative, table, stepColumn, taskColumn) => {
    for (const { line, cells } of table.rows) {
      const states = referencedStates(cells[stepColumn] ?? "", board);
      if (!states) {
        errors.push(
          `${relative}:${line}: cannot resolve plan step "${plain(cells[stepColumn] ?? "")}" on the status board`,
        );
        continue;
      }
      const done = states.find(([, state]) => PROGRESSED_STATES.has(state));
      if (!done) continue;
      for (const task of taskIds(cells[taskColumn] ?? "")) {
        note(task, `status board ${done[0]} is "${done[1]}" (${relative})`);
      }
    }
  };
  const relationship = tables(read(root, MASTER_PLAN, errors)).filter(
    (table) =>
      table.section === RELATIONSHIP_SECTION &&
      column(table, "plan step") === 0,
  );
  if (relationship.length === 0 || relationship[0].rows.length === 0) {
    errors.push(
      `${MASTER_PLAN}: no readable "${RELATIONSHIP_SECTION}" table with a "Plan step" column`,
    );
  }
  for (const table of relationship) mapping(MASTER_PLAN, table, 0, 1);
  const planDirectory = join(root, "docs/plan");
  const plans = existsSync(planDirectory)
    ? readdirSync(planDirectory)
        .filter((name) => name.endsWith(".md") && name !== "STATUS.md")
        .sort()
    : [];
  for (const name of plans) {
    const relative = `docs/plan/${name}`;
    for (const table of tables(readFileSync(join(root, relative), "utf8"))) {
      const tasks = column(table, "maps to");
      if (column(table, "step") === 0 && tasks > 0) {
        mapping(relative, table, 0, tasks);
      } else if (
        firstCells(table).some((label) => STEP_REFERENCE.test(label)) &&
        table.rows.some(({ cells }) => taskIds(cells.slice(1).join(" ")).length)
      ) {
        // A step table that names tasks under a renamed header.
        errors.push(
          `${relative}:${table.line}: step table header "${describeHeader(table)}" must start with "Step" and have a "Maps to" column`,
        );
      }
    }
  }
  return progressed;
}

// Task rows of every "Task … State" table. Unreadable rows are errors.
function taskStates(relative, content, errors) {
  const rows = [];
  for (const table of tables(content)) {
    const state = table.header.length - 1;
    if (column(table, "task") !== 0 || table.header[state] !== "state") {
      // A table listing tasks under a renamed header would otherwise be skipped.
      if (firstCells(table).some((label) => TASK_CELL.test(label))) {
        errors.push(
          `${relative}:${table.line}: task table header "${describeHeader(table)}" must start with "Task" and end with "State"`,
        );
      }
      continue;
    }
    for (const { line, cells } of table.rows) {
      const task = TASK_CELL.exec(plain(cells[0] ?? ""));
      if (!task || cells.length !== table.header.length) {
        errors.push(
          `${relative}:${line}: cannot read task row "${(cells[0] ?? "").slice(0, 40)}"`,
        );
        continue;
      }
      rows.push([line, task[1], plain(cells[state])]);
    }
  }
  if (rows.length === 0) errors.push(`${relative}: no readable task table`);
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
        for (const match of line.matchAll(pattern)) {
          if (NEGATION.test(match[1])) continue;
          errors.push(
            `${relative}:${number}: restates authorization ("${match[0]}"); link to ${BOARD} instead`,
          );
        }
      }
    }
  }
  const progressed = progressedTasks(root, errors);
  for (const relative of [BACKLOG, TRACK]) {
    const content = read(root, relative, errors);
    for (const [number, task, state] of taskStates(relative, content, errors)) {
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
