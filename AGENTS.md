# Project Working Agreement

Use this file together with `docs/PROJECT_INDEX.md` when working in this repository.

## Before a task

- Read `docs/PROJECT_INDEX.md` and the linked authoritative document for the affected module.
- Treat the authoritative module document as the source for detailed product rules. If sources conflict or a product scope decision is unclear, ask the project owner before making that decision.
- Keep one conversation focused on one reviewable outcome. Do not rely on old chat history as the source of current requirements.

## During and after a task

- Make the smallest changes that satisfy the confirmed outcome and verify them with checks appropriate to the change.
- When a substantive change is completed, update the relevant authoritative document and append an entry to `docs/CHANGELOG.md`. Assign a `TRM-<MODULE>-NNN` ID to a new feature or requirement change; small fixes may be recorded by date without a separate ID.
- Record only lasting product or technical choices in `docs/DECISIONS.md`. When a decision or requirement is replaced, retain the old entry and link it to its replacement instead of silently deleting it.
- Update `docs/PROJECT_INDEX.md` when module status, authoritative documents, open work, or verification evidence changes. Mark uncommitted or unverified workspace state explicitly; do not present it as a released baseline.
- Do not copy full AI conversations into project documents. A task ID and conversation title are enough to connect the work when useful.
- In the completion report, summarize changed behavior, documents updated, checks run, and any remaining uncertainty. The project owner does not need to duplicate this record manually.

## Documentation boundaries

- Keep `docs/PROJECT_INDEX.md` as the navigation and current-status overview, not a duplicate of detailed specifications.
- Keep existing module documents as the detailed source of truth unless a confirmed change requires updating them.
- Create a separate feature specification only for a substantial or cross-module feature; do not create one for every small fix.
- Record meaningful completed changes only. Do not add an entry for discussion that produced no accepted change.
