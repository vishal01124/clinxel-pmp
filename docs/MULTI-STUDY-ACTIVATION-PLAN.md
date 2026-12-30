# CLINXEL: separate clinical study activation plan

The currently active clinical EDC is Clinexel-PMP-001 v2.0. New studies may be planned by Sponsor Super Admin in Study Operations → Study portfolio / setup; an independent Sponsor reviewer may approve the plan. This does not activate a new clinical data environment or change the active protocol.

A separate active study requires the approved protocol/version and applicable consent material, schedule of events, data dictionary, clinical endpoints and safety reporting requirements, roles, site delegation, independent QA review, and approved deployment destination.

## Isolation architecture for the next study
Use a separately provisioned private study schema or authorized separate Supabase project, with an immutable study identifier, dedicated constrained runtime, separate protocol configuration/CRF versions, per-study enrollment and record IDs, consent/eligibility rules, study-specific audit and lock control, and explicit role/site/CRO membership. A selected study must be verified server-side on every operation; never rely on the browser's study selector or client-supplied site ID. The Supabase project target must be explicitly approved. No global clinical table or shared ID counter may automatically expose other studies. Sponsor's portfolio may aggregate permitted non-identifiable summaries only.

## Before activation
1. Sponsor approves the new study and obtains the approved source protocol.
2. PI and data manager verify the protocol-to-CRF traceability and clinical workflow. Record test evidence in Validation & UAT.
3. Verify cross-study reads, writes, exports, audit, attachments, and locking are denied, including direct API and database tests.
4. Run isolated mock recovery and authorized live role tests; approve backup/retention and recovery procedure.
5. Obtain independent QA acceptance and documented release authorization. No real patient records or clinical electronic signatures in this staging system.

The current release does not provision another live clinical schema or project. This protects the already configured PMP protocol and existing records.
