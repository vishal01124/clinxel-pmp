# VILOKZENT V4 development status — staging only

This increment is not a declaration that every V3.8–V4.4 roadmap item is complete or validated. All example records are fictional. No real patient data, clinical signature, regulatory validation, real allocation or payment is implied.

## New/changed in this increment

| Path | Function | Source and boundary |
| --- | --- | --- |
| Multi-study > selected study > Statistical Analysis | Approved SAP mapping appears before synthetic tools; expanded numeric descriptive results (variance, SE, min/max, range, IQR) | Existing authorized aggregate SQL; same eligibility and minimum-cell rules |
| PMP > Sponsor > Statistical Analysis; multi-study > Statistical Analysis | Variable-based lab: descriptive/frequency, Welch/pooled/paired t, ANOVA, Pearson/Spearman, linear regression, Fisher exact; sample size/ROC/KM remain in earlier synthetic lab | Explicit synthetic CSV or original synthetic fixture snapshot; no automatic demo substitution or clinical inference |
| Multi-study > demo sponsor > demo study > Biostatistics & Reports > Synthetic study data export center | Coded typed XLSX, site/visit/form filters, reconciliation, per-form sheets, dictionary, native chart; source fetch logged | Fixed isolated VZDEMO01 tenant and five reserved studies, original fixture revisions only; admin membership required, no free text, dates, nested/repeated data or operational raw entries |
| Multi-study > selected study > Overview | Scoped ageing buckets from query opening events; unknown explicitly counted; alert drill-downs, operational health index, three-completed-month forecast | Existing authorized summary metrics; forecast withheld for insufficient history/dates; no patient-level details |
| Multi-study > Presentation data | Stepwise tour through 16 synthetic modules and illustrative roles | Browser-only demo state, no automatic writes |
| XLSX writer | Excel header filters, existing frozen headers, typed numbers and native charts preserved | Text written as inline strings, not executable formulas |

## Fixed deployment regression

PMP role reassignment previously used the India-local day while the authorization gate and PostgreSQL RLS used the UTC day. After 18:30 UTC, a newly reassigned CRA could receive a 403 until midnight UTC. New assignment start/end calculations consistently use UTC; clinical visit/EC dates retain their original convention.

## Existing capabilities preserved

- Existing PMP and Multi-study workspaces, existing study configurations, authenticated role access and both light/dark themes.
- Sponsor approved aggregate reports, role-scoped EDC, PI attestation, CRA/DM source verification and query management, CTMS, document/IFU metadata, validation, finance and payment reconciliation.
- Existing isolated synthetic trial randomization/supply simulator. It is not an operational RTSM.
- Dedicated server-side demo cohort provisioning script with five fictional studies and 250 subjects, separately from the browser-only presentation environment. This release does not reset, reseed, or recreate credentials. Snapshot access is available only where those fixtures and the authorized account were previously provisioned.

## Remaining scope / acceptance gates

- V3.8: study-configurable operational RTSM, independent randomization/blinding validation, emergency unblinding and drug accountability remain study-dependent; keep simulation only.
- V3.9: separate authenticated read-only Auditor role and permission tests; full patient/visit reimbursements, fiscal/tax workflows; controlled demo reset and more demo user roles.
- V4.0: verify live cross-device demo accounts and end-to-end writes for all supported roles. Existing fixture scope excludes real data; do not fill operational studies with invented records. Additional role grants must be explicitly scoped.
- V4.1: configurable alert delivery/schedules, complete protocol-specific expected-form completeness, duplicate detection, risk thresholds and visit windows; avoid inventing missing denominators.
- V4.2: complete investigator workflow UAT including corrections, re-review and independent evidence; no clinical signatures.
- V4.3: independent auditor role and detailed inspection readiness evidence; do not claim compliance certification.
- V4.4: more advanced SAP-approved methods (repeated measures, nonparametric tests, multivariable/logistic/Cox, etc.), XLSX import, full audited PDF/export lifecycle and advanced sponsor intelligence. Operational participant-level sponsor export requires approved data-governance and role design; the current export does not bypass raw-clinical RLS for operational studies.
- Full cross-role manual live UAT, including future configurations, is required before presenting as a completely functioning enterprise clinical system.

## Tests and deployment

The research40 test verifies the numerical engine against independent SciPy reference results, duplicate/missing data handling, workbook reconciliation and no formula execution, and operational score/forecast boundaries. The platform40 SQL test verifies synthetic source scoping, sponsor/admin vs reviewer/CRC/unknown restrictions, and query ageing in an isolated PostgreSQL-compatible database. CI includes pre-existing workspace and database regression tests. The schema change adds private functions and an index; no destructive migrations or reseeding. Rollback: revert the release commit and redeploy the previous frontend/backend; the unused additive functions/index can remain safely. Retain existing backups.
