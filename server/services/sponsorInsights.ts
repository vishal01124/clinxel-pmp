import {readBundle} from '../db/readBundle.js';

// This service returns aggregates only. All queries execute with the existing actor-scoped
// database session. No participant identifiers, form values, or query text leave the server.
export async function sponsorInsights(){
 const today=new Date().toISOString().slice(0,10);
 const cohort="participant_id IS NOT NULL AND status<>'Screen Failure'";
 const data=await readBundle({
  cohort:{sql:`SELECT count(*)::int AS enrolled,count(age)::int AS age_n,avg(age)::float8 AS age_mean,
   stddev_samp(age)::float8 AS age_sd,percentile_cont(0.5) WITHIN GROUP (ORDER BY age)::float8 AS age_median,
   min(age) AS age_min,max(age) AS age_max FROM participants WHERE ${cohort}`},
  demographics:{sql:`SELECT COALESCE(NULLIF(trim(gender),''),'Not recorded') AS category,count(*)::int AS count FROM participants WHERE ${cohort} GROUP BY 1 ORDER BY 1`},
  trend:{sql:`SELECT substr(enrolment_date,1,7) AS month,count(*)::int AS enrolled FROM participants WHERE ${cohort} AND enrolment_date IS NOT NULL AND enrolment_date<>'' GROUP BY 1 ORDER BY 1`},
  disposition:{sql:'SELECT status AS category,count(*)::int AS count FROM participants GROUP BY status ORDER BY status'},
  endpoints:{sql:`SELECT count(DISTINCT p.id) FILTER(WHERE e.endpoint_category LIKE '%MACE%')::int AS mace,
   count(DISTINCT p.id) FILTER(WHERE e.endpoint_category LIKE '%PoCE%')::int AS poce,
   count(DISTINCT p.id) FILTER(WHERE e.endpoint_category LIKE '%TLF%')::int AS tlf
   FROM clinical_endpoints e JOIN participants p ON p.id=e.participant_record_id
   WHERE p.participant_id IS NOT NULL AND p.status<>'Screen Failure'`},
  safety:{sql:`SELECT count(*)::int AS ae,count(*) FILTER(WHERE a.is_serious=1)::int AS sae,
   count(DISTINCT p.id)::int AS ae_subjects,count(DISTINCT p.id) FILTER(WHERE a.is_serious=1)::int AS sae_subjects,
   count(*) FILTER(WHERE a.safety_review_status LIKE 'Pending%')::int AS pending
   FROM adverse_events a JOIN participants p ON p.id=a.participant_record_id WHERE p.participant_id IS NOT NULL AND p.status<>'Screen Failure'`},
  siteRows:{sql:`SELECT * FROM (WITH p AS (SELECT site_id,count(*) FILTER(WHERE ${cohort})::int AS enrolled,count(*)::int AS screened FROM participants GROUP BY site_id),
   f AS (SELECT p.site_id,count(*)::int AS saved,count(*) FILTER(WHERE f.status IN ('Submitted','Signed'))::int AS submitted,
   count(*) FILTER(WHERE f.status='Draft')::int AS draft,count(*) FILTER(WHERE f.completion_pct<100)::int AS incomplete
   FROM ecrf_forms f JOIN participants p ON p.id=f.participant_record_id GROUP BY p.site_id),
   v AS (SELECT p.site_id,count(*) FILTER(WHERE v.visit_status='Completed')::int AS completed,
   count(*) FILTER(WHERE v.visit_status='Completed' AND v.sdv_status='Verified')::int AS sdv,
   count(*) FILTER(WHERE v.visit_status='Completed' AND v.pi_signature_status<>'Signed')::int AS pending_pi,
   count(*) FILTER(WHERE v.visit_status NOT IN ('Completed','Missed') AND v.window_close_date<?)::int AS overdue_visits,
   count(*) FILTER(WHERE v.visit_status='Missed')::int AS missed FROM visits v JOIN participants p ON p.id=v.participant_record_id GROUP BY p.site_id),
   q AS (SELECT site_id,count(*) FILTER(WHERE status NOT IN ('Closed','Cancelled'))::int AS queries,
   count(*) FILTER(WHERE status='Answered')::int AS answered,count(*) FILTER(WHERE status='Reopened')::int AS reopened,
   count(*) FILTER(WHERE status NOT IN ('Closed','Cancelled') AND due_date<?)::int AS overdue_queries FROM queries GROUP BY site_id)
   SELECT s.site_code AS site,s.hospital_name AS hospital,s.enrolment_target AS target,
   COALESCE(p.enrolled,0) AS enrolled,COALESCE(p.screened,0) AS screened,
   COALESCE(f.saved,0) AS saved,COALESCE(f.submitted,0) AS submitted,COALESCE(f.draft,0) AS draft,COALESCE(f.incomplete,0) AS incomplete,
   COALESCE(v.completed,0) AS completed,COALESCE(v.sdv,0) AS sdv,COALESCE(v.pending_pi,0) AS pending_pi,COALESCE(v.overdue_visits,0) AS overdue_visits,COALESCE(v.missed,0) AS missed,
   COALESCE(q.queries,0) AS queries,COALESCE(q.answered,0) AS answered,COALESCE(q.reopened,0) AS reopened,COALESCE(q.overdue_queries,0) AS overdue_queries
   FROM sites s LEFT JOIN p ON p.site_id=s.id LEFT JOIN f ON f.site_id=s.id LEFT JOIN v ON v.site_id=s.id LEFT JOIN q ON q.site_id=s.id ORDER BY s.site_code) AS site_quality`,params:[today,today]},
  queryStatus:{sql:'SELECT status AS category,count(*)::int AS count FROM queries GROUP BY status ORDER BY status'},
  formQuality:{sql:`SELECT form_code AS form,count(*)::int AS saved,count(*) FILTER(WHERE status IN ('Submitted','Signed'))::int AS submitted,
    count(*) FILTER(WHERE completion_pct<100)::int AS incomplete FROM ecrf_forms GROUP BY form_code ORDER BY form_code`},
 });
 return {study:'Clinexel-PMP-001',target:1500,asOf:new Date().toISOString(),...data,cohort:data.cohort[0],endpoints:data.endpoints[0],safety:data.safety[0]};
}
