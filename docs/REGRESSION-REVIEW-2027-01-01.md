# CLINXEL staging regression review — 1 January 2027

**Scope:** existing features only; no new clinical protocol decisions or changes to real records. The hosted preview remains restricted to synthetic test data. This is developer verification, not clinical-system validation or approval.

## Findings and remediation

| Finding | Evidence | Remediation |
|---|---|---|
| Duplicate registration flag accepted truthy strings | Isolated PostgreSQL/API regression: a request with `confirm_not_duplicate: "false"` returned 201 instead of 409 | Require literal JSON boolean true; record reviewed duplicate confirmation in registration audit reason. Regression now checks missing, false, string false/true, number and real true flags and verifies record counts. |
| Possible duplicate review unavailable in the registration UI | Code review: API returned a candidate but registration form had no review control | Show matching coded ID, confirm only after source review, reset confirmation on field/site changes. |
| Repeated registration or correction submissions | Code review: patient forms had no synchronous submission gate | Single in-flight submit, disabled fields while saving, reset registration identity inputs after success. |
| Late patient/site/list responses can override newer reads | Code review plus controlled asynchronous guard unit test | Latest request owns the result; check selected participant ID, ignore stale responses, provide loading, retry and cancellation. |
| Documentation described older MFA and draft autosave workflows | Comparison with actual code | Document current staging password-only and explicit-save workflow. Production security validation stays pending. |

## Evidence and status

- **PASS (public browser smoke before release):** Site, CRO and Sponsor login forms loaded; email/password visible, no authenticator prompt on these screens; back navigation worked. No real account password supplied or live patient records accessed.
- **PASS (isolated synthetic API/DB suite):** 6 top-level tests with linked scenario assertions: multi-study sponsor/CRO/site creation and scope, role permissions, account resets, patient registration/correction, consent/eligibility/enrollment, baseline/follow-up EDC, repeated rows/calculations and field checks, revision conflicts, query response/closure, PI attestation/withdrawal, operational records, study control, exports/statistical calculations and isolated backup/restore with RLS and data fingerprints.
- **PASS (unit tests):** 4 registry guard tests and 4 browser credential preference tests. The request-guard tests are not full browser UAT.
- **PENDING:** real authorized staff account login and role-by-role browser UAT with test records, live concurrent-user/latency tests, authorized hosted backup and restoration rehearsal, protocol/CRF independent clinical review, production MFA/security review and formal QA validation. Local browser executable was unavailable, so no authenticated browser patient flow was exercised in this review.
- **Deployment:** frontend and backend must pass their automated workflows; check the live health version and GitHub Pages deployment result before claiming release success.

## Repeat regression

```sh
npx tsc --noEmit
npx tsc -p tsconfig.server.json --noEmit
node --import tsx --test tests/remember-login.test.ts tests/registry-guards.test.ts
npm run test:postgres
npx vite build --mode edge-staging --base=/clinxel-pmp/
```

The existing scheduled synthetic recovery workflow now includes the registry and saved-login tests. Do not test in a database containing actual patient data. No production validation status was changed.
