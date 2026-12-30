/// <reference types="vite/client" />
export const CLINXEL_PROJECT_URL = 'https://evtbgljzklntydjgwqtc.supabase.co';
export const CLINXEL_EDGE_URL = CLINXEL_PROJECT_URL + '/functions/v1/clinxel-api';
export const isHostedStaging = import.meta.env.MODE === 'edge-staging';
let accessToken = '';
export function setAccessToken(value: string) { accessToken = value; }
let currentUserId = 'USR-01';

export function setApiUserId(userId: string) {
  currentUserId = userId;
}

export function getApiUserId(): string {
  return currentUserId;
}

export class ApiError extends Error { constructor(message:string,public status:number,public details:any){super(message);} }

export async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  if (isHostedStaging && !accessToken) throw new Error('Sign in required.');
  const res = await fetch(isHostedStaging ? CLINXEL_EDGE_URL + url : url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(isHostedStaging ? { Authorization: 'Bearer ' + accessToken } : { 'x-user-id': currentUserId }),
      ...(options?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (isHostedStaging && res.status === 401) { accessToken = ''; window.dispatchEvent(new Event('clinxel-session-expired')); }
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`,res.status,data);
  }
  return data as T;
}

export function exportToCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map((r) =>
      headers
        .map((h) => {
          const val = r[h] === null || r[h] === undefined ? '' : String(r[h]);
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
