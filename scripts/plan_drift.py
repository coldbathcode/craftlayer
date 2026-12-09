#!/usr/bin/env python3
"""Reject drift between the status board and the documents that index work.

The status board (docs/plan/STATUS.md) is the one place that states what is
authorized and what comes next. Other entry documents link to it instead of
restating authorization, and their task tables must not call a task
"Not started" or "Planned" when the status records say work on it exists.

Run directly with an optional repository root (defaults to the parent of this
script's directory); scripts/check-docs.py also calls check() on every run.
Standard library only.
"""
from __future__ import annotations

from pathlib import Path
import re
import sys

BOARD = Path('docs/plan/STATUS.md')
DELIVERY_STATUS = Path('docs/delivery/status.md')
BACKLOG = Path('docs/delivery/backlog.md')
TRACK = Path('docs/delivery/minecraft-track.md')
# Entry documents that must point at the board for authorization state.
POINTER_FILES = (
    Path('README.md'), Path('docs/README.md'), BACKLOG, TRACK, DELIVERY_STATUS,
    Path('docs/delivery/roadmap.md'),
)
# Of those, the ones that must not restate current authorization themselves.
# delivery/status.md is dated checkpoint history and may quote past decisions.
NO_RESTATEMENT_FILES = tuple(path for path in POINTER_FILES if path != DELIVERY_STATUS)
BOARD_SECTION = '## Authorization and next step'
RESTATEMENTS = (
    re.compile(r'\b(?:is|are|remains?|still|now|already)\s+(?:[\w-]+\s+){0,2}authori[sz]ed\b', re.IGNORECASE),
    re.compile(r'\bnext\s+authori[sz]ed\b', re.IGNORECASE),
)
TASK_ID = re.compile(r'\b(CL-(?:\d{2}|F\d+)-\d{2}|REV-\d{2})\b')
LINK = re.compile(r'\[[^\]\n]*\]\(([^)\s]+)\)')
STALE_STATES = ('Not started', 'Planned')
# Status-board step states that mean work exists (see docs/plan/RUNNING.md).
PROGRESSED_STEP_STATES = {'In progress', 'Built', 'Done'}


def _cells(line: str) -> list[str]:
    return [cell.strip() for cell in line.strip().strip('|').split('|')]


def _read(root: Path, relative: Path, errors: list[str]) -> str:
    path = root / relative
    if not path.is_file():
        errors.append(f'{relative}: missing')
        return ''
    return path.read_text()


def _current_lines(content: str):
    """Yield (number, line) outside sections whose heading marks them historical."""
    historical = False
    for number, line in enumerate(content.splitlines(), start=1):
        if line.startswith('## '):
            historical = 'historical' in line.lower()
        if not historical:
            yield number, line


def _links_to_board(root: Path, relative: Path, content: str) -> bool:
    board = (root / BOARD).resolve()
    for target in LINK.findall(content):
        destination = target.split('#', 1)[0]
        if destination and ((root / relative).parent / destination).resolve() == board:
            return True
    return False


def _progressed_tasks(root: Path, errors: list[str]) -> dict[str, str]:
    """Map task ID -> where the status records say work on it exists."""
    progressed: dict[str, str] = {}
    for line in _read(root, DELIVERY_STATUS, errors).splitlines():
        if line.startswith('## '):
            for task in TASK_ID.findall(line):
                progressed.setdefault(task, f'{DELIVERY_STATUS} heading "{line[3:].strip()}"')
    step_states: dict[str, str] = {}
    for line in _read(root, BOARD, errors).splitlines():
        if re.match(r'^\| [A-Z]\d+ \|', line):
            cells = _cells(line)
            if len(cells) >= 4:
                step_states[cells[0]] = cells[3]
    for plan in sorted((root / 'docs/plan').glob('*.md')):
        if plan.name == BOARD.name:
            continue
        for line in plan.read_text().splitlines():
            match = re.match(r'^\| \*\*([A-Z]\d+)\*\* \|', line)
            if not match:
                continue
            step = match.group(1)
            state = step_states.get(step)
            if state in PROGRESSED_STEP_STATES:
                for task in TASK_ID.findall(_cells(line)[-1]):
                    progressed.setdefault(task, f'status board step {step} is "{state}"')
    return progressed


def _task_states(content: str):
    for number, line in enumerate(content.splitlines(), start=1):
        if not line.startswith('| '):
            continue
        cells = _cells(line)
        task = TASK_ID.match(cells[0].lstrip('['))
        if task and len(cells) >= 3:
            yield number, task.group(1), cells[-1]


def check(root: Path) -> list[str]:
    errors: list[str] = []
    board = _read(root, BOARD, errors)
    if board and BOARD_SECTION not in board:
        errors.append(f'{BOARD}: missing "{BOARD_SECTION}" section')
    for relative in POINTER_FILES:
        content = _read(root, relative, errors)
        if content and not _links_to_board(root, relative, content):
            errors.append(f'{relative}: must link to {BOARD} for authorization and next step')
        if relative in NO_RESTATEMENT_FILES:
            for number, line in _current_lines(content):
                for pattern in RESTATEMENTS:
                    match = pattern.search(line)
                    if match:
                        errors.append(f'{relative}:{number}: restates authorization ("{match.group(0)}"); '
                                      f'link to {BOARD} instead')
    progressed = _progressed_tasks(root, errors)
    for relative in (BACKLOG, TRACK):
        for number, task, state in _task_states(_read(root, relative, errors)):
            if task in progressed and state.startswith(STALE_STATES):
                errors.append(f'{relative}:{number}: {task} is "{state}" but {progressed[task]}')
    return errors


def main(argv: list[str]) -> int:
    root = Path(argv[1]).resolve() if len(argv) > 1 else Path(__file__).resolve().parents[1]
    errors = check(root)
    for error in errors:
        print(f'ERROR: {error}', file=sys.stderr)
    print('Plan drift: ' + ('FAIL' if errors else 'PASS'))
    return int(bool(errors))


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
