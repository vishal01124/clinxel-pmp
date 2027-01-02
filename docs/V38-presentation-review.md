# VILOKZENT | Presentation review · 2 January 2027

**Use synthetic data only.** This is a staging walkthrough. It does not establish fitness for clinical use, electronic signatures, payments or allocation. No live accounts or records were seeded, modified or certified.

## What was checked

Source review at 94ea811 across PMP navigation, multi-study screens and selected routes. Both portal selectors were visible at the hosted login. Local Chromium runs used mock responses for Owner, Sponsor, CRC, PI, CRA, DM, QA, PM, Finance and Medical Monitor. Checks included study switching, dashboard counts, sidebar, tasks and calendar. The Sponsor mock does not distinguish Admin from Reviewer. A visible tab does not establish permission to read, export or write. Some modules were stubbed in the navigation harness.

Separate local preview checks covered queries, visits, patient journey, quality panels, reporting, startup, documents, ePRO and statistics. These previews do not verify current hosted backend responses. No signed-in roster was available. **Individual IDs verified in live sessions: zero.**

## Role review and remaining acceptance checks

| Role | Observed scope or gap | What to prove with a synthetic account before presenting |
|---|---|---|
| Platform Owner | Portfolio, studies and sponsor accounts. Separate from clinical delegation. | Confirm study totals and sponsor separation. Never use an owner login as proof of clinical access. |
| System Administrator / PMP Sponsor Super Admin | Team access, sites, reports, CRF and analysis. | Check expired delegation, account status, removal and re-login in a disposable test study. |
| Sponsor / Sponsor Admin | PMP reporting and tools. Multi-study analytics, finance and enterprise modules. | Compare site totals to source counts. Verify only authorized admins can approve and record sample payments. |
| Sponsor Reviewer | Shares sponsor-facing UI. Admin conditions gate selected actions. | Verify no administrative or payment writes. Check masked exports independently. |
| CRC | PMP registration, baseline, follow-ups, queries, safety, devices, deviations and documents. | Rehearse missing consent, screen failure, enrollment, missed visit, query reply and reload. Confirm the second site stays out of view. |
| PI | Similar PMP navigation to CRC. Hosted PMP monitoring signing disabled. | Show eligibility review in rehearsal. Do not demonstrate a real signature. Verify delegation and review responsibility. |
| CRA | Monitoring and verification. Hosted PMP SDV button restricted to CRA. | Compare submitted, corrected and verified forms. Confirm a change triggers appropriate re-review. |
| Data Manager | PMP queries, reports, monitoring and locks. Multi-study Validation Center. | Check replies, verified closure, open items before freeze and history after an approved test unlock. |
| PM / CRO Project Manager | PMP monitoring, reports and deviations. Multi-study Finance and Validation Center. | Reconcile milestones with overdue tasks and compare site budgets without combining currencies. |
| Medical Monitor | PMP safety and patient context. Multi-study EDC and monitoring visible. | Verify limited identifiers, incident follow-up and overdue review routing. |
| Finance Officer / Finance | PMP Dashboard and Study Operations only. Multi-study Finance includes budget, invoiced, paid, outstanding, pending, overdue and reconciliation. | Test partial receipt, duplicate reference, rejected invoice, approved balance, currency isolation and site limits. Confirm inactive subscriptions block writes. |
| QA Officer / QA | PMP audit, monitoring, deviations and readiness. Multi-study Audit tab is broadly visible. | Check actor, UTC time, target, action and reason. Compare filtered CSV with the visible subset. Verify actual results are scoped per grant. |
| Auditor | No distinct delegated Auditor found in the reviewed role selectors. Rehearsal includes an observer persona. | Prioritize a separate read-only, time-limited, study-scoped grant with masked exports and access logging. QA can have operational duties and should not stand in for this test. |

## Findings ranked by presentation impact

1. **High** — Missing proof for each ID and role boundary. Use a private test roster with opaque alias, portal, study, site, role, expiry, expected actions, actual result and timestamp. Never record passwords or patient details. For each alias verify sign-in, assigned study, allowed action, denied action, export scope, refresh and sign-out. Repeat for an expired grant and a second study. Keep results private.
2. **High** — PMP audit, devices, deviations, lock history and Phase 0 could look empty after failed loads. This release adds loading, failure and retry states. Five forced failures were checked locally. Audit retry and filtered CSV were exercised. A blank visit ID replaces the example lock target. Require a nonblank reason and prevent repeated submission while pending. Server-side eligibility and authorization still need verification.
3. **High** — Dashboard semantics differ. Multi-study follow-ups depend on tagged CTMS tasks and SDV reflects submitted forms. PMP may count visits. Avoid comparing percentages without showing the denominator, time window and site filter. Add a drill-down with source records and a last-refreshed timestamp.
4. **High** — Finance visibility differs by portal. Multi-study payment entry is admin-gated for approved invoices with currency on an open study and an outstanding balance. Review segregation of duties, duplicate receipt prevention, reversals, payment evidence and reconciliation exceptions before relying on totals. Use the rehearsal for synthetic matching only.
5. **Medium** — Empty sections may reflect missing grants, subscription settings, unavailable data or zero records. Do not inject dummy counts into live dashboards. Build a separate resettable tenant with two fictional sites, pending and expired documents, one screen failure, one overdue follow-up, a disputed invoice, an unresolved query and an open deviation. Validate teardown and cross-study isolation first.
6. **Medium** — Local tasks and preview drafts are not shared workflow evidence. Global search can miss results beyond the loaded subset. Prioritize server-backed task ownership, paginated search, document version history, review escalation and a study-specific readiness checklist.

## Presentation script · approximately five minutes

1. At the login page select **Presentation demo · V3.8**. Alternatively use Multi-study → Sponsor → selected study → Enterprise Workbench → V3.8 rehearsal. Stay inside this view when changing personas. Leaving or reloading clears the session. The scenario has eight fictional subject slots, fourteen kits, six reviews and three INR invoices. It never reads the signed-in study.
2. CRC → Participants → SIM-002 → Assign demo arm → Dispense kit. Show SIM-008 blocked without consent. On SIM-006 confirm screening, switch to PI and review eligibility. Each site has one block of four, two per arm including the seeded assignment. The sequence is an open-label toy shuffle. Never use this for clinical assignments.
3. Supply → show expiry, quarantine and low stock. CRC returns a kit under Participants. CRA reconciles the return and verifies a visit. Review queue → CRC answers Q-01 and DM closes it. Switch to Medical Monitor, QA, PM, Platform Owner and System Administrator for the remaining examples. These are simulated acknowledgments.
4. Finance → show INR 50,000 budget, 38,000 invoiced, 16,000 matched and 22,000 unpaid including pending. INV-01 has a 14,000 overdue balance. Finance checks INV-02, Sponsor approves it and Finance matches both remaining balances. The rehearsal has no bank connection.
5. Auditor → Audit → filter INV-02 → export three events as JSON. The session history is resettable. Switch to CRC and reset before repeating.
6. V3.5 is separate. Sign in with an authorized Sponsor account → AI & OCR → Intelligent Workbench. Use synthetic listings for reconciliation. Review OCR against the original and confirm evidence manually. Prior Pages run 53301812477 succeeded. No end-to-end OCR accuracy test was performed here.

## Release checks

Local role-switch rehearsal, JSON export and reset passed. Automated unit checks cover consent, role restrictions, balanced blocks, duplicate assignments, stock selection, returns and repeat settlement. These checks cover the rehearsal only. Before any real operational use, separately validate access control, durable event history, stock accountability, backup recovery and independent review of the allocation design.
