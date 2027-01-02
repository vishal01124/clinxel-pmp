// Deployment smoke test: disposable synthetic project ONLY, never reads clinical data.
import pg from 'pg';
import {readFileSync} from 'node:fs';
import crypto from 'node:crypto';
const ref='evtbgljzklntydjgwqtc', id=crypto.randomUUID(), secret=crypto.randomBytes(32).toString('hex'),password=crypto.randomBytes(24).toString('hex'),salt=crypto.randomBytes(32).toString('hex');
const hash=crypto.createHash('sha256').update(secret).digest('hex'),digest=crypto.pbkdf2Sync(password,salt,120000,32,'sha256').toString('hex');
let db,created=false,stage='configuration';
try{
 const url=new URL(process.env.CLINXEL_DATABASE_URL||'');
 if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!=='aws-1-eu-west-2.pooler.supabase.com'||url.username!=='postgres.'+ref||url.port!=='5432'||url.pathname!=='/postgres'||!url.password)throw Error();
 url.search='';db=new pg.Client({connectionString:url.toString(),ssl:{ca:readFileSync(process.env.PMP_DB_CA_FILE,'utf8'),rejectUnauthorized:true},connectionTimeoutMillis:15000});await db.connect();
 stage='fixture';const forms=[{code:'CI_BASELINE',title:'Synthetic smoke test',visit_code:'V0',fields:[{key:'height',label:'Height',type:'number',required:true,unit:'cm'},{key:'weight',label:'Weight',type:'number',required:true,unit:'kg'},{key:'bmi',label:'BMI',type:'bmi',required:true,height_key:'height',weight_key:'weight'}]}];
 await db.query("INSERT INTO clinxel_demo.projects(id,owner_id,title,snapshot,token_hash,password_salt,password_hash,expires_at) VALUES ($1,$2,'CI disposable synthetic demo',$3::jsonb,$4,$5,$6,now()+interval '10 minutes')",[id,'ci-demo:'+id,JSON.stringify(forms),hash,salt,digest]);created=true;
 const base='https://'+ref+'.supabase.co/functions/v1/clinxel-api';
 const call=async(path,body,expected=200)=>{stage=path;const r=await fetch(base+path+'?forceFunctionRegion=eu-west-2',{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(r.status!==expected)throw Error();return r.json()};
 await call('/demo-owner',null,401);await call('/demo/open',{token:secret,password:'wrong'},401);
 const access={token:secret,password,syntheticOnly:true};
 const opened=await call('/demo/open',access);if(opened.forms.length!==1||opened.subject!==null)throw Error();
 const s=await call('/demo/subject',access);
 const actor={...access,subjectToken:s.subjectToken,form_code:'CI_BASELINE'};
 await call('/demo/submit',{...actor,data:{height:170}},400);
 const entry=await call('/demo/submit',{...actor,data:{height:170,weight:68,bmi:999}});if(entry.data.bmi!==23.5)throw Error();
 await call('/demo/feedback',{...actor,field_key:'height',message:'Synthetic peer-review smoke test'});
 const own=await call('/demo/open',actor);if(own.entries.length!==1||own.entries[0].data.bmi!==23.5)throw Error();
 const another=await call('/demo/subject',access);const isolated=await call('/demo/open',{...access,subjectToken:another.subjectToken});if(isolated.entries.length)throw Error();
 stage='database verification';const v=await db.query('SELECT (SELECT count(*)::int FROM clinxel_demo.subjects WHERE project_id=$1) AS subjects,(SELECT count(*)::int FROM clinxel_demo.entries WHERE project_id=$1) AS entries,(SELECT count(*)::int FROM clinxel_demo.feedback WHERE project_id=$1) AS comments',[id]);if(v.rows[0].subjects!==2||v.rows[0].entries!==1||v.rows[0].comments!==1)throw Error();
 await db.query('UPDATE clinxel_demo.projects SET active=false WHERE id=$1 AND owner_id=$2',[id,'ci-demo:'+id]);await call('/demo/open',access,404);
 console.log('Live demo: password protection, anonymous owner denial, subject isolation, validation, BMI, submission, feedback, database persistence, revocation verified.');
}catch{console.error('Synthetic demonstration smoke test failed at '+stage+' (no tokens or records printed).');process.exitCode=1;}finally{if(db){if(created)try{await db.query('DELETE FROM clinxel_demo.projects WHERE id=$1 AND owner_id=$2',[id,'ci-demo:'+id]);console.log('Disposable synthetic demo removed.')}catch{console.error('Fixture cleanup failed; fixture expires in ten minutes.');process.exitCode=1;}await db.end().catch(()=>{});}}
