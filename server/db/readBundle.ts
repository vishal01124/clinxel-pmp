import {getDb} from './connection.js';
type QuerySpec={sql:string;params?:unknown[];one?:boolean};
type Row=Record<string,unknown>;
// Only fixed server-authored SELECT statements; values stay parameterized.
// Execute independent RLS-protected reads in one PostgreSQL statement/snapshot.
export async function readBundle(specs:Record<string,QuerySpec>):Promise<Record<string,any>>{
 const db=getDb(), entries=Object.entries(specs);
 if(process.env.PMP_MODE!=='edge-staging'){
  const rows:Record<string,Row|Row[]|undefined>={};
  for(const [key,spec] of entries){
   const query=db.prepare(spec.sql);
   rows[key]=spec.one?await query.get(...(spec.params||[])):await query.all(...(spec.params||[]));
  }
  return rows;
 }
 const parts:string[]=[],params:unknown[]=[];
 for(const [key,spec] of entries){
  if(!/^[a-zA-Z][a-zA-Z0-9]*$/.test(key)||!/^\s*SELECT\b/i.test(spec.sql))throw Error('Invalid fixed read bundle.');
  parts.push(spec.one?`(SELECT row_to_json(r) FROM (${spec.sql}) r LIMIT 1) AS "${key}"`:`(SELECT COALESCE(json_agg(r),'[]'::json) FROM (${spec.sql}) r) AS "${key}"`);
  params.push(...(spec.params||[]));
 }
 const row=await db.prepare('SELECT '+parts.join(', ')).get(...params);
 if(!row)throw Error('Read bundle returned no result.');
 // SQL NULL is equivalent to the original missing single row (undefined).
 for(const [key,spec] of entries)if(spec.one&&row[key]===null)row[key]=undefined;
 return row;
}
