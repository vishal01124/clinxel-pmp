/** UTC calendar dates only. Never substitute a document's filing due date for expiry. */
export const expiryStates = ['Expired', 'Due today', 'Expiring soon', 'Current', 'Not recorded', 'Invalid date'] as const;
export type ExpiryState = typeof expiryStates[number];
export type ExpiryDocument = {expiry_date?: string | null};
const DAY = 86_400_000;
function dateMs(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(value + 'T00:00:00.000Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10) === value ? ms : null;
}
export function expiryReview(value: unknown, today: string, horizon = 30): {state: ExpiryState; days: number | null} {
  const now = dateMs(today);
  if (now === null || !Number.isInteger(horizon) || horizon < 1 || horizon > 365) throw Error('Invalid expiry review reference date or warning window.');
  if (value == null || (typeof value === 'string' && !value.trim())) return {state:'Not recorded',days:null};
  const expiry = dateMs(value);
  if (expiry === null) return {state:'Invalid date',days:null};
  const days = (expiry-now)/DAY;
  return {state:days<0?'Expired':days===0?'Due today':days<=horizon?'Expiring soon':'Current',days};
}
export function countExpiry(docs: ExpiryDocument[], today: string, horizon: number) {
  const counts = Object.fromEntries(expiryStates.map(s=>[s,0])) as Record<ExpiryState,number>;
  for(const d of docs) counts[expiryReview(d.expiry_date,today,horizon).state]++;
  return counts;
}
export function filterExpiry<T extends ExpiryDocument>(docs: T[], state: ExpiryState | '', today: string, horizon: number) {
  return state ? docs.filter(d => expiryReview(d.expiry_date,today,horizon).state === state) : docs;
}
