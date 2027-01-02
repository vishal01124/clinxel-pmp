# VILOKZENT development handoff

Snapshot for 2 January 2027 · [Desktop staging](https://vishal01124.github.io/clinxel-pmp/) · Synthetic test data only

## Where to resume

The deployed baseline is [V3.2](https://github.com/vishal01124/clinxel-pmp/actions/runs/53287604064) on `main` at `f63bca3`. The next work is on `feature/v3.3-startup-d72a00e`. The [V3.3 implementation](https://github.com/vishal01124/clinxel-pmp/commit/d72a00ecddac3a6666e6e2c413710ecf4ac0a45f) is in review. Check current branch heads and deployments before relying on this snapshot.

| Milestone | What is available | Limits |
| --- | --- | --- |
| Desktop design | VILOKZENT branding, 3D V and ECG login, light and dark workspaces, patient-themed recruitment visual | Desktop-first design |
| [V3.0](https://github.com/vishal01124/clinxel-pmp/commit/144d002f2809c26fcbdfcfd5d30c35f7d099562e) | Command Center, role-aware Ctrl+K search, in-app notifications, calendar, personal tasks and widget layout | Tasks and layout are browser-local. Read state is temporary. Multi-study search previews the first 25 subjects and queries each. |
| [V3.1](https://github.com/vishal01124/clinxel-pmp/commit/16b4d0a4bc6e576b1240d1c0eb15bd1fa773532d) | PMP-001 Patient 360°, visit progress, date and EDC flags, visual edit-check preview | Rules are preview-only. No automatic queries or saved rules. Advanced validation remains open. |
| V3.2 | Site risk action plans, SIV / IMV / close-out report drafts, CAPA and 5 Whys worksheet, lock review checklist | Temporary drafts with text download. Word/PDF, durable drafts and QA closure history remain open. Checkboxes cannot authorize a lock. |
| V3.3 branch | PMP-001 startup tracker and searchable document repository | No expiry alerts or document version history yet. No deployment in this snapshot. |

## Review the V3.3 branch

1. Open Study Operations → Overview & inbox. Filter by site or study-wide records. Review regulatory, training, milestone and eTMF counts, overdue items and next due date. Open a row to use its existing detail view.
2. Open the document repository with an authorized role. Search title, category, filename or version. Combine scope, verification status and missing-version filters, then clear them. Test an empty response separately from a failed fetch.
3. Treat counts as a summary of visible records only. No visible record does not establish missing paperwork. Counts cannot authorize activation. Due dates are UTC and are distinct from document expiry dates.
4. Check both desktop themes. Confirm permissions and cross-site separation with synthetic accounts. No database changes were made for these V3 previews.

Source files are `src/pages/ManagementPage.tsx`, `src/pages/OperationsPages.tsx`, `src/components/StartupReview.tsx` and `src/lib/startupReview.ts`. Two focused tests in `tests/startupReview.test.ts` and an isolated browser smoke test passed locally. Full build and signed-in verification remain open. The partial local workspace lacked Vite and PDF/OCR dependencies for a full type check.

## Next development decisions

Inspect the authorized document API for explicit expiry dates and stable document family IDs. Keep unknown expiry separate from expired. Do not infer revision history from matching filenames. If metadata is missing, propose the required data model and permissions first. Coordinate ownership in the PR before changing shared files. Update this note when the deployment or branch changes.

## Paste into a new ChatGPT chat with GitHub access

> Continue VILOKZENT in vishal01124/clinxel-pmp. Read docs/VILOKZENT-HANDOFF.md on feature/v3.3-startup-d72a00e, check the latest PR, main and deployment, and compare the branch against main. Summarize what is live and pending in Hinglish. Review V3.3 startup and eTMF changes, run focused tests and identify the next safe step for expiry alerts and version history. Use only synthetic data and preserve role and site permissions. Do not merge or deploy until explicitly requested.
