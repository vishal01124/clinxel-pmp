/// <reference types="vite/client" />
export const CLINXEL_PROJECT_URL = 'https://evtbgljzklntydjgwqtc.supabase.co';
export const CLINXEL_EDGE_URL = CLINXEL_PROJECT_URL + '/functions/v1/clinxel-api';
export const isHostedStaging = import.meta.env?.MODE === 'edge-staging';
let accessToken = '';
let generation=0;
const pendingReads=new Map<string,Promise<any>>();
// Only simultaneous identical reads are coalesced. Never cache clinical responses.
export function setAccessToken(value: string) { accessToken=value;generation++;pendingReads.clear(); }
export function edgeUrl(path:string,regional=true){
 const url=new URL(CLINXEL_EDGE_URL+path);
 if(regional)url.searchParams.set('forceFunctionRegion','eu-west-2');
 return url.toString();
}
let currentUserId = 'USR-01';

export function setApiUserId(userId: string) {
  currentUserId = userId;
}

export function getApiUserId(): string {
  return currentUserId;
}

export class ApiError extends Error { constructor(message:string,public status:number,public details:any){super(message);} }

export async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  if(isHostedStaging&&!accessToken)throw new Error('Sign in required.');
  const method=(options?.method||'GET').toUpperCase(),read=method==='GET';
  const token=accessToken,sessionGeneration=generation;
  // Clear in-flight deduplication on mutations, but never replay a write.
  if(!read)pendingReads.clear();
  const reuse=read&&isHostedStaging&&!options;
  if(reuse&&pendingReads.has(url))return pendingReads.get(url)! as Promise<T>;
  const request=async()=>{
    const init:RequestInit={
      ...options,method,cache:'no-store',
      headers:{...(options?.body?{'Content-Type':'application/json'}:{}),
        ...(isHostedStaging?{Authorization:'Bearer '+token}:{'x-user-id':currentUserId}),...options?.headers},
      signal:options?.signal||AbortSignal.timeout(read?30000:60000),
    };
    let res:Response;
    // Regional invocation puts the API beside its database. A safe GET may fall back once.
    // A write is never automatically retried; its commit outcome might be unknown.
    let fallback=false;
    try{
      res=await fetch(isHostedStaging?edgeUrl(url):url,init);
    }catch(e){
      if(isHostedStaging&&read&&!init.signal?.aborted){fallback=true;res=await fetch(edgeUrl(url,false),init);}
      else throw new Error(read?'Request interrupted. Please refresh.':'Request interrupted. Check whether the change was saved before retrying.');
    }
    if(isHostedStaging&&read&&!fallback&&[502,503,504].includes(res.status)&&!init.signal?.aborted)
      res=await fetch(edgeUrl(url,false),init);
    const data=await res.json().catch(()=>({}));
    if(isHostedStaging&&generation!==sessionGeneration)throw new Error('Session changed.');
    if(isHostedStaging&&res.status===401){setAccessToken('');window.dispatchEvent(new Event('clinxel-session-expired'));}
    if(!res.ok)throw new ApiError(data.error||`Request failed (${res.status})`,res.status,data);
    return data as T;
  };
  const task=request();
  if(reuse)pendingReads.set(url,task);
  try{return await task;}finally{
    if(reuse&&pendingReads.get(url)===task)pendingReads.delete(url);
    if(!read)pendingReads.clear();
  }
}

export function exportToCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map((r) =>
      headers
        .map((h) => {
          const raw = r[h] === null || r[h] === undefined ? '' : String(r[h]);
          const val = /^[=+@-]|^[\t\r\n]/.test(raw)&&typeof r[h]!=='number'?"'"+raw:raw;
          return `"${val.replace(/"/g, '""')}"`;
        })
        .join(',')
    ),
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
