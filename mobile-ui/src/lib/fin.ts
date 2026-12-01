// Helpers for the /financials answer: rows (one per field and period) → per-field series.

export type FinRow = { field: string; label: string; period_end: string; value: number | null; unit: string; derived: boolean; license_tag?: string }
export type FinData = { periods: { period_end: string; label: string }[]; rows: FinRow[]; not_available: Record<string, string> }

/** Values of one field in period order (oldest → newest), with the period's short label ("Q4 FY26"). */
export function series(d: FinData | undefined, field: string): { label: string; value: number | null }[] {
  if (!d) return []
  const byEnd = new Map(d.rows.filter((r) => r.field === field).map((r) => [r.period_end, r.value]))
  return [...d.periods].sort((a, b) => a.period_end.localeCompare(b.period_end))
    .map((p) => ({ label: p.label, value: byEnd.get(p.period_end) ?? null }))
}

/** Join several fields into chart rows: [{label, revenue, net_income}, …], last n periods. */
export function table(d: FinData | undefined, fields: string[], n: number) {
  const cols = fields.map((f) => series(d, f))
  const base = cols[0] ?? []
  return base.map((p, i) => Object.fromEntries([['label', p.label], ...fields.map((f, j) => [f, cols[j][i]?.value ?? null])]))
    .slice(-n) as Record<string, any>[]
}

export const latest = (d: FinData | undefined, field: string) => {
  const s = series(d, field).filter((x) => x.value != null)
  return s.length ? s[s.length - 1].value : null
}
