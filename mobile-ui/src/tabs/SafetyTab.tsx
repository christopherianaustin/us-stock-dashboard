// Safety: "Is it risky?" (beginner audit, Nov 2026)
// Debt in words, "X of 9 health checks passed", bankruptcy risk as a word (not the Altman number), how much the
// price swings, and the dividend in Rupiah per Rp 1 juta. Numbers and the full checklist sit under "See more".
import { Bar, BarChart, XAxis, YAxis } from 'recharts'
import { ep, usePrefetchAI, useData, useSettings } from '../lib/data'
import { dateShort, num, pct, rpS, rpShort } from '../lib/format'
import { latest, table, type FinData } from '../lib/fin'
import { useL } from '../lib/i18n'
import * as P from '../lib/plain'
import { AIInsight } from '../components/AIInsight'
import { C, ChartBox, Legend, TapTip, axisTick } from '../components/charts'
import { DataCard, Empty, NA, Row, SeeMore, ToneChip, Val } from '../components/ui'

const x2 = (v: number) => `${num(v, 2)}x`

export function SafetyTab({ rate }: { rate: number }) {
  usePrefetchAI(['profitability_health'])
  const L = useL()
  const { lang } = useSettings()
  const rat = useData<any>(ep.ratios)
  const bal = useData<FinData>((tk) => ep.financials(tk, 'quarterly', 'balance'))
  const tech = useData<any>(ep.technicals)
  const div = useData<any>(ep.dividends)
  const prof = useData<any>(ep.profile)
  const isFin = !!prof.data?.is_financial_company

  return (
    <>
      <AIInsight tab="profitability_health" standalone />

      {/* Debt */}
      <DataCard q={rat} title={L('How much debt?', 'Seberapa besar utangnya?')} info="debt_to_equity">
        {(r) => {
          const e = P.debtToEquity(r.debt_to_equity?.value ?? null, lang, isFin && r.debt_to_equity?.value == null)
          const rows = bal.data ? table(bal.data, ['cash', 'total_debt'], 8) : []
          const nd = bal.data ? latest(bal.data, 'net_debt') : null
          return (
            <>
              <div className="flex items-center gap-2"><ToneChip tone={e.tone}>{e.label}</ToneChip></div>
              {e.sentence && <p className="t-label-m text-navy mt-2 mb-0">{e.sentence}</p>}
              {rows.length > 0 && (
                <>
                  <ChartBox h={160}>
                    <BarChart data={rows} margin={{ top: 8, right: 0, left: -4, bottom: 0 }} barGap={2}>
                      <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={0} tickFormatter={(l) => String(l).replace(' FY', "'")} />
                      <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={(v) => rpShort(v * rate, 0).replace('Rp ', '')} />
                      <TapTip fmt={(v) => rpS(v, rate)} />
                      <Bar isAnimationActive={false} dataKey="cash" name={L('Cash', 'Kas')} fill={C.green} radius={[3, 3, 0, 0]} />
                      <Bar isAnimationActive={false} dataKey="total_debt" name={L('Money owed', 'Utang')} fill={C.red} radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ChartBox>
                  <Legend items={[[L('Cash', 'Kas'), C.green], [L('Money owed (debt)', 'Utang'), C.red]]} />
                </>
              )}
              {nd != null && <p className="t-label-m text-navy mt-2 mb-0">{nd <= 0
                ? L(`Has ${rpS(-nd, rate)} more cash than debt.`, `Punya kas ${rpS(-nd, rate)} lebih banyak dari utang.`)
                : L(`Owes ${rpS(nd, rate)} more than it has in cash.`, `Utangnya ${rpS(nd, rate)} lebih besar dari kas.`)}</p>}
              <SeeMore>
                <div className="flex flex-col gap-3">
                  <Row label={L('Debt per Rp 1 of owners’ money (debt to equity)', 'Utang per Rp 1 modal pemilik (DER)')} value={<Val v={r.debt_to_equity} f={x2} />} />
                  <Row label={L('Short-term assets vs bills due (current ratio)', 'Aset lancar vs tagihan jatuh tempo (rasio lancar)')} value={<Val v={r.current_ratio} f={x2} />} />
                  <Row label={L('Profit vs interest to pay (interest coverage)', 'Laba vs bunga yang dibayar (cakupan bunga)')} value={<Val v={r.interest_coverage} f={x2} />} />
                </div>
              </SeeMore>
            </>
          )
        }}
      </DataCard>

      {/* Health checks and bankruptcy risk */}
      <DataCard q={rat} title={L('Financial health checks', 'Cek kesehatan keuangan')} info="piotroski">
        {(r) => <Health r={r} isFin={isFin} />}
      </DataCard>

      {/* Price swings */}
      <DataCard q={tech} title={L('How much does the price swing?', 'Seberapa besar gejolak harganya?')} info="volatility">
        {(d) => {
          const k = d.risk?.value
          if (!k) return <NA reason={d.risk?.na_reason} />
          const sw = P.priceSwings(k.volatility_1y ?? null, lang)
          return (
            <>
              <div className="flex items-center gap-2"><span className="t-label text-navy">{L('Price swings', 'Gejolak harga')}</span><ToneChip tone={sw.tone}>{sw.label}</ToneChip></div>
              {sw.sentence && <p className="t-label-m text-navy mt-2 mb-0">{sw.sentence}</p>}
              <div className="flex flex-col gap-3 mt-4">
                <Row label={L('Biggest drop, last 1 year', 'Penurunan terbesar, 1 tahun')} value={k.max_drawdown_1y != null ? pct(k.max_drawdown_1y, 0) : '—'} />
                <Row label={L('Biggest drop, last 5 years', 'Penurunan terbesar, 5 tahun')} value={k.max_drawdown_5y != null ? pct(k.max_drawdown_5y, 0) : '—'} />
              </div>
              <p className="t-action text-dgrey mt-2 mb-0">{L('"Biggest drop" = the largest fall from a high point to a low point. Past swings do not predict future ones.', '"Penurunan terbesar" = turun paling dalam dari titik tertinggi ke terendah. Gejolak masa lalu tidak memprediksi masa depan.')}</p>
              <SeeMore>
                <div className="flex flex-col gap-4">
                  <Row label={L('Moves vs the market (beta)', 'Gerak vs pasar (beta)')} value={k.beta != null ? num(k.beta, 2) : '—'} sub={P.beta(k.beta ?? null, lang).sentence || undefined} />
                  <Row label={L('Return for the risk taken (Sharpe)', 'Imbal hasil untuk risikonya (Sharpe)')} value={k.sharpe_1y != null ? num(k.sharpe_1y, 2) : '—'} sub={P.sharpe(k.sharpe_1y ?? null, lang).label} />
                </div>
              </SeeMore>
            </>
          )
        }}
      </DataCard>

      {/* Dividends */}
      <DataCard q={div} title={L('Cash paid to shareholders (dividend)', 'Dividen untuk pemegang saham')} info="dividend_yield">
        {(d) => !d.pays_dividend ? <Empty icon="coin">{L('This company does not pay a dividend. Profits are kept in the business or used to buy back shares.', 'Perusahaan ini tidak membagikan dividen. Laba disimpan di bisnis atau dipakai untuk membeli kembali saham.')}</Empty> : <Dividends d={d} rate={rate} />}
      </DataCard>
    </>
  )
}

function Health({ r, isFin }: { r: any; isFin: boolean }) {
  const L = useL()
  const pio = r.piotroski
  const alt = r.altman_z
  const z = alt?.value as number | null
  const passed = pio?.value as number | null
  const risk = z == null ? null : z >= 2.99 ? { w: L('Low', 'Rendah'), t: 'good' as const } : z >= 1.81 ? { w: L('Medium', 'Sedang'), t: 'neutral' as const } : { w: L('High', 'Tinggi'), t: 'watch' as const }
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="t-label text-navy">{L('Health checks passed', 'Cek kesehatan lulus')}</span>
        {passed != null ? <ToneChip tone={passed >= 7 ? 'good' : passed >= 4 ? 'neutral' : 'watch'}>{L(`${passed} of ${pio.tests_run}`, `${passed} dari ${pio.tests_run}`)}</ToneChip> : <NA reason={pio?.na_reason} />}
      </div>
      <p className="t-action text-dgrey mt-1 mb-0">{L('Simple yes/no tests on profit, debt and efficiency from the last 2 years of reports.', 'Tes ya/tidak sederhana tentang laba, utang, dan efisiensi dari laporan 2 tahun terakhir.')}</p>
      <div className="flex items-center justify-between gap-3 mt-4">
        <span className="t-label text-navy">{L('Bankruptcy risk', 'Risiko bangkrut')}</span>
        {risk ? <ToneChip tone={risk.t}>{risk.w}</ToneChip> : <NA reason={alt?.na_reason ?? (isFin ? L('Not meaningful for banks', 'Tidak bermakna untuk bank') : undefined)} />}
      </div>
      <SeeMore label={L('See every check', 'Lihat semua cek')}>
        {pio?.checks?.length ? (
          <ul className="list-none m-0 p-0 flex flex-col gap-2.5">
            {pio.checks.map((c: any) => (
              <li key={c.name} className="flex gap-2">
                <span className={`size-5 rounded-full grid place-items-center shrink-0 text-[11px] font-bold ${c.passed == null ? 'bg-lgrey text-grey' : c.passed ? 'bg-up-bg text-up' : 'bg-down-bg text-down'}`}>
                  {c.passed == null ? '–' : c.passed ? '✓' : '✗'}</span>
                <span>
                  <span className="t-label-m text-navy block">{c.name}</span>
                  <span className="t-action text-dgrey block">{c.explanation}{c.detail ? ` (${c.detail})` : ''}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="t-action text-dgrey mt-3 mb-0">
          {L(`The checks are the Piotroski score. Bankruptcy risk comes from the Altman Z-score${z != null ? ` (${num(z, 2)}: above 3 = low, 1.8 to 3 = medium, below 1.8 = high)` : ''}.`,
            `Cek ini adalah skor Piotroski. Risiko bangkrut dari skor Altman Z${z != null ? ` (${num(z, 2)}: di atas 3 = rendah, 1,8 sampai 3 = sedang, di bawah 1,8 = tinggi)` : ''}.`)}
        </p>
      </SeeMore>
    </>
  )
}

function Dividends({ d, rate }: { d: any; rate: number }) {
  const L = useL()
  const y = d.yield_ttm?.value as number | null
  const thisYear = new Date().getFullYear()
  const bars = Object.entries((d.annual_dps?.value ?? {}) as Record<string, number>)
    .filter(([yr]) => Number(yr) < thisYear).slice(-8).map(([yr, v]) => ({ y: yr, v: v * rate }))
  return (
    <>
      {y != null && <p className="t-body text-navy m-0">{L(`Pays about Rp ${num(y * 1e6, 0)} a year for every Rp 1 juta invested (${pct(y)}).`, `Membayar sekitar Rp ${num(y * 1e6, 0)} per tahun untuk setiap Rp 1 juta yang diinvestasikan (${pct(y)}).`)}</p>}
      <div className="flex flex-col gap-3 mt-4">
        <Row label={L('Years in a row it raised the dividend', 'Tahun berturut-turut dividen naik')} value={<Val v={d.growth_streak_years} f={(x) => L(`${x} years`, `${x} tahun`)} />} />
        <Row label={L('Share of profit paid out', 'Porsi laba yang dibagikan')} value={<Val v={d.payout_ratio} f={(x) => pct(x, 0)} />} />
        <Row label={L('Own shares before this date for the next one (ex-dividend date)', 'Miliki saham sebelum tanggal ini untuk dividen berikutnya (tanggal ex-dividen)')} value={<Val v={d.next_ex_dividend_date} f={(x) => dateShort(x)} />} />
      </div>
      {bars.length > 1 && (
        <div className="mt-5">
          <div className="t-label text-navy">{L('Dividend per share by year', 'Dividen per saham per tahun')}</div>
          <ChartBox h={150}>
            <BarChart data={bars} margin={{ top: 8, right: 0, left: -6, bottom: 0 }}>
              <XAxis dataKey="y" tick={axisTick} axisLine={false} tickLine={false} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} width={50} tickFormatter={(v) => rpShort(v, 0).replace('Rp ', '')} />
              <TapTip fmt={(v) => `Rp ${num(v)}`} />
              <Bar isAnimationActive={false} dataKey="v" name={L('Dividend', 'Dividen')} fill={C.purple} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ChartBox>
        </div>
      )}
    </>
  )
}
