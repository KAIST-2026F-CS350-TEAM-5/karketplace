# Contributing

## Workflow

1. Every change starts as an issue on the **Karketplace Kanban** board, created from a template in
   `.github/ISSUE_TEMPLATE`. Feature issues state their SRS requirement ids and acceptance criteria
   in Given-When-Then form.
2. Branch from `main`, named after the issue: `feat/12-FR-LIST-01-create-listing`,
   `fix/34-duplicate-message-seq`, `refactor/45-extract-outbox-dispatcher`, `docs/3-srs-v1-1`.
3. Open a pull request with the template. It closes its issue (`Closes #12`).
4. Another team member reviews it with the checklist in the template and leaves comments on the
   code, not only "LGTM". The author answers with follow-up commits.
5. Merge after approval and green CI. `main` accepts no direct pushes.

## Kanban columns

Backlog → Sprint Ready → In Progress (at most 2 per person) → In Review → Done

## Labels

| Group | Labels |
| --- | --- |
| Type | `type:feat`, `type:bug`, `type:refactor`, `type:test`, `type:docs`, `type:deps`, `type:change-request` |
| Priority | `priority:high`, `priority:medium`, `priority:low` |
| Module | `mod:auth`, `mod:listing`, `mod:request`, `mod:chat`, `mod:exchange`, `mod:review`, `mod:moderation`, `mod:notification` |

## Requirement changes

When Team 14 and Team 5 agree on a change:

1. Record the meeting in `docs/meetings/YYYY-MM-DD-<topic>.md`.
2. Open a `type:change-request` issue with the change, before and after, and the affected
   requirement ids.
3. Update the SRS, SDD, UML, API contract and tests in the same pull request or the one right after.

Traceability chain: SRS requirement id → SDD section → API route → issue → branch and pull request
→ test (`describe('FR-EX-02: ...')`).

## Bugs

Every defect is a `type:bug` issue with the requirement id, steps to reproduce, expected result and
actual result. The fix pull request first adds a test that fails on the bug, then the fix that makes
it pass.

## Refactoring

Refactoring goes in its own `type:refactor` issue and `refactor/...` pull request, never mixed with
a feature. The description states that the API contract and the existing tests are unchanged.

## Dependencies

Versions are pinned by `pnpm-lock.yaml`; CI installs with `--frozen-lockfile`. Adding or upgrading a
package is its own `type:deps` pull request.
