# Multi-study dashboard and presentation data

The multi-study dashboard now uses the same components for every study selected in the portfolio, whether the study exists today or is created later. No study-code-specific condition is needed. It uses authorized API read results and does not insert fictional counts into a study.

## Dashboard

- Recruitment progress and 3D patient illustration only when a recruitment count is available.
- Site activation and form-based source data verification.
- Site-wise targets versus enrollment, CTMS follow-up completion by site, participant disposition, query lifecycle, recruitment trend, SDV and operational review status.
- Detailed subject and query counts are fetched through the existing authorized clinical list endpoints (only totals are retained). For other roles the chart uses the existing aggregate scope and distinguishes unknown values from zero.
- Multi-study does not expose a general aggregate clinical visit lifecycle. The live chart describes follow-up task completion and uses Approved as completed. It does not equate task approval with a documented clinical visit.
- The site-level target respects the selected delegated site scope.
- Finance uses authorized approved amounts by currency. No currency conversion or cash transfer.
- Navigation opens the existing authorized modules. Search loads up to 5,000 accessible subject/query records per source with completeness checks rather than stopping after the first 25. Very large or failed searches explicitly report unavailable sources.

## Presentation mode

Login to Multi-study, select any study, then open **Presentation data** in the sidebar or dashboard. An automatically generated, clearly labeled fictional data set is available even for a new empty study. It starts with two sites, 16–19 subjects (depending on study identity), protocol visit examples, seven queries, three invoices, a 50,000 INR budget, and example evidence/review records. All eight delegated study roles plus Sponsor, Auditor and Platform Owner can switch between simulated personas. Acting in the presentation changes fictional state only, with an audit event in the simulation. All demo data initially comes from the same deterministic seed for the selected study; sample changes persist locally in this browser under a per-study key. Reset clears that study's example data only.

Connected workflows: CRC screening and visit completion, PI enrollment and sample form review, CRA SDV and query creation, CRC query response, CRA/DM query closure, Medical Monitor safety review, QA CAPA/training/document review, PM milestones, Finance invoice review and sample receipt matching, Sponsor approval, Auditor read-only review/export. eTMF, device IFU, regulatory and EC, protocol amendment, CRF definition, validation and lock-readiness examples have reviewable sample records. The existing V3.5, V3.6, V3.7 and V3.8 labs are linked within the presentation; their data are separate synthetic examples.

Presentation mode does not provision accounts, grant real auditor privileges, insert records in the staging backend, replace the authorized study CRF/visit schedule, or simulate real payments/e-signatures. Across devices a common server-side demonstration tenant would require additional backend configuration and testing. This release uses the existing backend API and needs no database migration.

## Verification

Mock browser tests checked navigation and dashboard cards for ten multi-study role personas. A separate browser walkthrough exercised the connected demo state, role switching, cross-study isolation, audit filtering and image placement. Unit tests cover data generation, enrollment, role guard, finance transitions and live chart aggregation. Deployment CI verifies compilation and repository tests. Authenticated individual accounts and clinical backend operations remain unverified in this session.
