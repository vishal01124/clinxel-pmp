export type VersionRecord = {
 id:string; kind:string; site_id:string|null; title:string; status:string;
 document_family_id?:string|null; document_previous_id?:string|null;
 document_sequence?:number|null; document_expiry?:string|null;
};
export function documentFamilies<T extends VersionRecord>(records:T[]){
 const map=new Map<string,T[]>();
 for(const r of records)if(r.kind==='etmf'&&r.document_family_id&&Number.isInteger(r.document_sequence)){
   const list=map.get(r.document_family_id)||[];list.push(r);map.set(r.document_family_id,list);
 }
 return [...map.values()].map(versions=>{
   versions.sort((a,b)=>Number(b.document_sequence)-Number(a.document_sequence));
   return {latest:versions[0],current:versions.find(v=>v.status==='Approved')||null,versions};
 });
}
export function versionState<T extends VersionRecord>(row:T,records:T[]){
 if(!row.document_family_id)return 'Unlinked legacy record';
 const family=documentFamilies(records).find(f=>f.latest.document_family_id===row.document_family_id);
 if(!family)return 'Version information unavailable';
 if(family.current?.id===row.id)return 'Current approved';
 if(row.status==='Approved')return 'Superseded approved';
 return family.latest.id===row.id?'Latest · '+row.status:'Retained · '+row.status;
}
export function canCreateNext<T extends VersionRecord>(row:T,records:T[]){
 return Boolean(row.document_family_id&&['Approved','Returned'].includes(row.status)&&!records.some(r=>r.document_previous_id===row.id));
}
