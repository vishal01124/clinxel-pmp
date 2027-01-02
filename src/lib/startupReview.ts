export const tracks = {
  regulatory: 'Regulatory approvals',
  training: 'Staff training',
  milestone: 'Milestones',
  etmf: 'eTMF documents',
};
type Item = {
  kind: string;
  site_id: string | null;
  status: string;
  due_date: string | null;
};
export function startupRows<T extends Item>(
  records: T[],
  rules: Record<string, unknown>,
  scope: string,
  today: string,
) {
  return Object.entries(tracks)
    .filter(([kind]) => !!rules[kind])
    .map(([kind, label]) => {
      const rows = records.filter(
        (r) =>
          r.kind === kind &&
          (scope === 'all' ||
            (scope === 'study' ? r.site_id == null : r.site_id === scope)),
      );
      const late = rows.filter(
        (r) =>
          r.status !== 'Approved' &&
          r.due_date &&
          r.due_date.slice(0, 10) < today,
      );
      const approved = rows.filter((r) => r.status === 'Approved');
      const upcoming = rows
        .filter(
          (r) =>
            r.status !== 'Approved' &&
            r.due_date &&
            r.due_date.slice(0, 10) >= today,
        )
        .sort((a, b) => a.due_date!.localeCompare(b.due_date!));
      return {
        kind,
        label,
        rows,
        late,
        approved,
        next: upcoming[0]?.due_date?.slice(0, 10),
      };
    });
}
export type DocumentRow = {
  scope?: string;
  site_id?: string | null;
  expiry_date?: string | null;
  title?: string;
  category?: string;
  file_name?: string;
  version?: string | number;
  verification_status?: string;
};
export function filterDocuments<T extends DocumentRow>(
  docs: T[],
  query: string,
  scope: string,
  status: string,
  missing: boolean,
) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return docs.filter((d) => {
    if (
      (scope && d.scope !== scope) ||
      (status && d.verification_status !== status)
    )
      return false;
    if (missing && String(d.version ?? '').trim()) return false;
    const fields = [d.title, d.category, d.file_name, d.version, d.scope]
      .join(' ')
      .toLowerCase();
    return words.every((w) => fields.includes(w));
  });
}
