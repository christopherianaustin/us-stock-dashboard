// Full statement page (Income / Balance / Cash flow, sideways-scrolling table). Opened from the Money tab's
// "See full report" button; the Money tab itself is in MoneyTab.tsx.
import { useState } from 'react'
import { ep, useData, useSettings } from '../lib/data'
import { num, pct, rpShort } from '../lib/format'
import { type FinData } from '../lib/fin'
import { useL, useT } from '../lib/i18n'
import { ErrorLine, Pills, Skeleton } from '../components/ui'

type Period = 'quarterly' | 'annual'

/* ---------- Full statement page: Income / Balance / Cash flow, sideways-scrolling table ---------- */
export function StatementPage({ period: p0, rate, onClose }: { period: Period; rate: number; onClose: () => void }) {
  const t = useT()
  const L = useL()
  const { ticker } = useSettings()
  const [period, setPeriod] = useState<Period>(p0)
  const [st, setSt] = useState<'income' | 'balance' | 'cashflow'>('income')
  const q = useData<FinData>((tk) => ep.financials(tk, period, st))
  const fmt = (v: number | null, unit: string) => v == null ? '—'
    : unit === 'USD' ? rpShort(v * rate, 1).replace('Rp ', '')
      : unit === 'ratio' ? pct(v, 1) : unit === 'USD/shares' ? num(v * rate) : unit === 'shares' ? `${num(v / 1e6)}M` : num(v, 2)
  const d = q.data
  const periods = d ? [...d.periods].sort((a, b) => b.period_end.localeCompare(a.period_end)) : []
  const fields = d ? [...new Map(d.rows.map((r) => [r.field, r])).values()] : []
  const cell = (f: string, end: string) => d!.rows.find((r) => r.field === f && r.period_end === end)

  return (
    <div className="fixed inset-0 z-30 bg-white flex flex-col" role="dialog" aria-label={t('full_statement')}>
      <div className="flex items-center gap-3 px-6 h-[58px] shrink-0">
        <button type="button" onClick={onClose} aria-label={L('Back', 'Kembali')} className="size-6 grid place-items-center bg-transparent border-0 p-0 cursor-pointer relative after:absolute after:-inset-2.5">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M20 12H5M11 5l-7 7 7 7" stroke="#082F57" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <span className="t-link text-navy">{ticker} · {L('Full statement', 'Laporan lengkap')}</span>
      </div>
      <div className="px-6 flex flex-col gap-3 shrink-0">
        <Pills label={L('Statement', 'Laporan')} value={st} onChange={setSt} options={[{ key: 'income', label: L('Income', 'Laba rugi') }, { key: 'balance', label: L('Balance', 'Neraca') }, { key: 'cashflow', label: L('Cash flow', 'Arus kas') }]} />
        <Pills small label={L('Period', 'Periode')} value={period} onChange={setPeriod} options={[{ key: 'quarterly', label: t('quarterly') }, { key: 'annual', label: t('annual') }]} />
        <p className="t-action text-dgrey m-0">{L('Amounts in Rp (K, M, B, T). Swipe sideways for older periods.', 'Jumlah dalam Rp (K, M, B, T). Geser ke samping untuk periode lama.')} <span className="text-purple font-bold">•</span> = {L('calculated by us.', 'dihitung oleh kami.')}</p>
      </div>
      <div className="flex-1 overflow-auto mt-3 border-t border-grey2">
        {q.loading ? <div className="p-4 flex flex-col gap-2">{Array.from({ length: 10 }, (_, i) => <Skeleton key={i} h={28} className="!rounded-md" />)}</div>
          : q.error || !d ? <div className="p-6"><ErrorLine onRetry={q.retry} detail={q.error} kind={q.errKind} /></div> : (
          <table className="border-collapse text-[12px] leading-4">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-20 bg-lgrey text-left px-3 py-2 t-action-b text-navy min-w-[150px]">{L('Item', 'Pos')}</th>

                {periods.map((p) => <th key={p.period_end} className="sticky top-0 z-10 bg-lgrey px-3 py-2 t-action-b text-navy whitespace-nowrap text-right">{p.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f.field} className="border-b border-grey2">
                  <td className="sticky left-0 z-10 bg-white px-3 py-2 font-medium text-navy max-w-[160px]">{f.label}</td>
                  {periods.map((p) => {
                    const c = cell(f.field, p.period_end)
                    return <td key={p.period_end} className="px-3 py-2 text-right font-bold text-navy whitespace-nowrap">
                      {fmt(c?.value ?? null, f.unit)}{c?.derived && <span className="text-purple"> •</span>}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
