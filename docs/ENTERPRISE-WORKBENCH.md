# VILOKZENT Enterprise Clinical Workbench (staging)
Open a multi-study sponsor account > study > Enterprise Workbench. In CRF Studio select Quality & amendment tests. Existing study workflow, RLS, access delegation, publishing and clinical lock are unchanged. All pages are lazy-loaded at the study level.

## Implemented
- Risk & CAPA: scoped site aggregate overdue-query flags with configurable exploratory review threshold, XLSX export, corrective action creation as an audited CTMS task. Submit and independent approval are handled by existing CTMS.
- TMF oversight: paginated authorized records, status filter, file hash and due date, page export; existing filing and review remain authoritative.
- CRF QA: generate source-referenced draft UAT cases, compare uploaded prior CRF library with current draft, CSV export. No automatic publish.
- Statistics lab: synthetic descriptive statistics, two-sided Fisher exact, Kaplan–Meier with tied events/censoring; XLSX including survival chart. Inputs local, not study subjects.
- Standards mapping: editable CRF metadata to draft target variable/domain and derivation notes, XLSX download. No automatic conformance certification.
- Integration lab: strict unquoted CSV synthetic identifier validation and preview/export; no actual hospital/device/lab connectivity or EDC write.
- Trial simulation: balanced-block synthetic allocation plus supply count reconciliation, exports; existing Demo EDC Builder supports synthetic questionnaire design and shared test forms.
- Report drafts: editable CSR, safety, deviation and PMCF outline from actual authorized aggregate operational snapshot, explicit placeholders for unreviewed results.
- Release readiness navigation links to actual validation evidence, access, CRF review, eTMF and audit.

## Not production-ready
No clinical certification, production e-signature, actual randomization/dispensing, licensed MedDRA/WHODrug, validated CDISC datasets, actual lab/ePRO connectors, automated database backups or confirmed disaster recovery. These need independent approval, licences, integration contracts, production security (including MFA), performance qualification, and formal clinical system validation. Synthetic test utilities never write clinical records. User-entered mapping/report/test inputs are local and must be downloaded before leaving. No patient identifiers or real clinical records may be used. DORMEDS untouched.
