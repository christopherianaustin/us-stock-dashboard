// Money: "Does the company make money, and is it growing?" (beginner audit, Nov 2026)
// Plain names: Total sales, Profit after everything, Cash left over. Expert detail sits under "See more";
// the full statements are one tap away.
import { useState } from 'react'
import { Bar, BarChart, Cell, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ep, usePrefetchAI, useData, useSettings } from '../lib/data'
import { dateShort, num, pct, pctSigned, rp, rpS, rpShort } from '../lib/format'
import { latest, table, type FinData } from '../lib/fin'
import { useL, useT } from '../lib/i18n'
import * as P from '../lib/plain'
import { AIInsight } from '../components/AIInsight'
import { C, ChartBox, Legend, TapTip, axisTick } from '../components/charts'
import { Badge, DataCard, Empty, NA, Pills, Row, SeeMore, ToneChip, Val } from '../components/ui'

type Period = 'quarterly' | 'annual'
const shortRp = (rate: number) => (v: number) => rpShort(v * rate, 0).replace('Rp ', '')
const tick = (l: string) => String(l).replace(' FY', "'")

export function MoneyTab({ rate, onFullStatement }: { rate: number; onFullStatement: (p: Period) => void }) {
  usePrefetchAI(['financials'])
  const t = useT()
  const L = useL()
  const [period, setPeriod] = useState<Period>('quarterly')
  const n = period === 'quarterly' ? 8 : 5
  const inc = useData<FinData>((tk) => ep.financials(tk, period, 'income'))
  const cf = useData<FinData>((tk) => ep.financials(tk, period, 'cashflow'))
  const ern = useData<any>(ep.earnings)
  const rat = useData<any>(ep.ratios)
  const money = (v: number) => rpS(v, rate)

  return (
    <>
      <AIInsight tab="financials" standalone />

      <Pills label={L('Period', 'Periode')} value={period} onChange={setPeriod}
        options={[{ key: 'quarterly', label: t('quarterly') }, { key: 'annual', label: t('annual') }]} />

      {/* Sales and profit */}
      <DataCard q={inc} title={L('Sales and profit', 'Penjualan dan laba')} info="revenue" h={200}>
        {(d) => {
          const rows = table(d, ['revenue', 'net_income'], n)
          const nm = latest(d, 'net_margin')
          return !rows.length ? <Empty icon="doc">{L('No financial statements are available for this company.', 'Laporan keuangan perusahaan ini tidak tersedia.')}</Empty> : (
            <>
              <ChartBox h={190}>
                <BarChart data={rows} margin={{ top: 8, right: 0, left: -4, bottom: 0 }} barGap={2}>
                  <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={0} tickFormatter={tick} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={shortRp(rate)} />
                  <ReferenceLine y={0} stroke={C.grey2} />
                  <TapTip fmt={money} />
                  <Bar isAnimationActive={false} dataKey="revenue" name={L('Total sales', 'Total penjualan')} fill={C.purpleLight} radius={[3, 3, 0, 0]} />
                  <Bar isAnimationActive={false} dataKey="net_income" name={L('Profit after everything', 'Laba bersih')} fill={C.purple} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ChartBox>
              <Legend items={[[L('Total sales', 'Total penjualan'), C.purpleLight], [L('Profit after everything', 'Laba bersih'), C.purple]]} />
              {nm != null && <p className="t-label-m text-navy mt-3 mb-0">{nm >= 0
                ? L(`Keeps Rp ${num(nm * 100, 0)} as profit from every Rp 100 of sales.`, `Menyisakan laba Rp ${num(nm * 100, 0)} dari setiap Rp 100 penjualan.`)
                : L(`Loses Rp ${num(-nm * 100, 0)} on every Rp 100 of sales.`, `Rugi Rp ${num(-nm * 100, 0)} dari setiap Rp 100 penjualan.`)}</p>}
              <p className="t-action text-dgrey mt-1 mb-0">{L('Tap a bar to see exact values.', 'Ketuk batang untuk melihat angka pastinya.')} <Badge tag={d.rows[0]?.license_tag} /></p>
            </>
          )
        }}
      </DataCard>

      {/* Did it beat expectations? */}
      <DataCard q={ern} title={L('Did it beat expectations?', 'Sesuai perkiraan?')} info="eps_surprise">
        {(d) => <Earnings d={d} rate={rate} />}
      </DataCard>

      {/* Cash left over */}
      <DataCard q={cf} title={L('Cash left over', 'Sisa kas')} info="fcf">
        {(d) => {
          const rows = table(d, ['operating_cash_flow', 'capex', 'fcf'], n).map((r) => ({ ...r, capex: r.capex == null ? null : -Math.abs(r.capex) })) as Record<string, any>[]
          const last = latest(d, 'fcf')
          return !rows.length ? <NA reason={L('No cash flow statement', 'Tidak ada laporan arus kas')} /> : (
            <>
              <ChartBox h={160}>
                <BarChart data={rows} margin={{ top: 8, right: 0, left: -4, bottom: 0 }}>
                  <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={0} tickFormatter={tick} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={shortRp(rate)} />
                  <ReferenceLine y={0} stroke={C.grey} />
                  <TapTip fmt={money} />
                  <Bar isAnimationActive={false} dataKey="fcf" name={L('Cash left over', 'Sisa kas')} radius={[3, 3, 0, 0]}>
                    {rows.map((r, i) => <Cell key={i} fill={(r.fcf ?? 0) >= 0 ? C.purple : C.red} />)}
                  </Bar>
                </BarChart>
              </ChartBox>
              {last != null && <p className="t-label-m text-navy mt-2 mb-0">{last >= 0
                ? L(`Last period it had ${money(last)} left after paying for running and growing the business.`, `Periode terakhir tersisa ${money(last)} setelah biaya operasi dan investasi.`)
                : L(`Last period it spent ${money(-last)} more cash than it brought in.`, `Periode terakhir kas keluar ${money(-last)} lebih banyak dari kas masuk.`)}</p>}
              <SeeMore label={L('Where the cash comes from', 'Dari mana kasnya')}>
                <ChartBox h={170}>
                  <BarChart data={rows} margin={{ top: 8, right: 0, left: -4, bottom: 0 }} barGap={1}>
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={0} tickFormatter={tick} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={shortRp(rate)} />
                    <ReferenceLine y={0} stroke={C.grey} />
                    <TapTip fmt={money} />
                    <Bar isAnimationActive={false} dataKey="operating_cash_flow" name={L('Cash from the business', 'Kas dari bisnis')} fill={C.blue} radius={[3, 3, 0, 0]} />
                    <Bar isAnimationActive={false} dataKey="capex" name={L('Spent on equipment', 'Belanja aset')} fill={C.grey} />
                  </BarChart>
                </ChartBox>
                <Legend items={[[L('Cash from the business (operating cash flow)', 'Kas dari bisnis (arus kas operasi)'), C.blue], [L('Spent on buildings and equipment (capex)', 'Belanja gedung dan peralatan (capex)'), C.grey]]} />
              </SeeMore>
            </>
          )
        }}
      </DataCard>

      {/* Growth */}
      <DataCard q={rat} title={t('growth')} info="cagr">
        {(r) => <Growth r={r} />}
      </DataCard>

      {/* Profit */}
      <DataCard q={rat} title={L('How profitable is it?', 'Seberapa menguntungkan?')} info="margins">
        {(r) => <Profit r={r} />}
      </DataCard>

      <button type="button" onClick={() => onFullStatement(period)}
        className="w-full bg-white rounded-2xl shadow-card p-4 flex items-center justify-between border-0 cursor-pointer">
        <span className="t-link text-navy">{L('See full report', 'Lihat laporan lengkap')}</span>
        <span className="size-7 rounded-full bg-lavender grid place-items-center text-purple font-bold">›</span>
      </button>
    </>
  )
}

const signedPct = (x: number) => <span className={x >= 0 ? 'text-[#048a62]' : 'text-down'}>{pctSigned(x * 100, 0)}</span>

function Growth({ r }: { r: any }) {
  const L = useL()
  const { lang } = useSettings()
  const g = P.revenueGrowth(r.revenue_yoy?.value ?? null, lang)
  return (
    <>
      {g.sentence && <p className="t-label-m text-navy mt-0 mb-3"><ToneChip tone={g.tone}>{g.label}</ToneChip> {g.sentence}</p>}
      <div className="flex flex-col gap-4">
        <Row label={L('Sales vs a year ago', 'Penjualan vs setahun lalu')} value={<Val v={r.revenue_yoy} f={signedPct} />} />
        <Row label={L('Profit per share vs a year ago', 'Laba per saham vs setahun lalu')} value={<Val v={r.eps_yoy} f={signedPct} />} />
        <Row label={L('Sales growth per year, last 5 years', 'Pertumbuhan penjualan per tahun, 5 tahun')} value={<Val v={r.revenue_cagr_5y} f={signedPct} />} />
      </div>
      <SeeMore>
        <div className="flex flex-col gap-4">
          <Row label={L('Sales growth per year, last 3 years', 'Pertumbuhan penjualan per tahun, 3 tahun')} value={<Val v={r.revenue_cagr_3y} f={signedPct} />} />
          <Row label={L('Profit per share growth per year, 3 years', 'Pertumbuhan laba per saham per tahun, 3 tahun')} value={<Val v={r.eps_cagr_3y} f={signedPct} />} />
          <Row label={L('Profit per share growth per year, 5 years', 'Pertumbuhan laba per saham per tahun, 5 tahun')} value={<Val v={r.eps_cagr_5y} f={signedPct} />} />
        </div>
      </SeeMore>
    </>
  )
}

function Profit({ r }: { r: any }) {
  const L = useL()
  const { lang } = useSettings()
  const nm = P.netMargin(r.net_margin?.value ?? null, lang)
  const roe = P.roe(r.roe?.value ?? null, lang)
  const lvl = (k: string, g: number, o: number) => r[k]?.value != null ? <ToneChip tone={P.simpleLevel(r[k].value, g, o, lang).tone}>{P.simpleLevel(r[k].value, g, o, lang).label}</ToneChip> : null
  return (
    <>
      <div className="flex flex-col gap-4">
        <Row label={L('Profit per Rp 100 of sales', 'Laba dari tiap Rp 100 penjualan')}
          value={<span className="inline-flex items-center gap-2"><ToneChip tone={nm.tone}>{nm.label}</ToneChip><Val v={r.net_margin} f={(x) => `Rp ${num(x * 100, 0)}`} /></span>} />
        <Row label={L("Profit on owners' money (ROE)", 'Laba dari modal pemilik (ROE)')}
          value={<span className="inline-flex items-center gap-2"><ToneChip tone={roe.tone}>{roe.label}</ToneChip><Val v={r.roe} f={(x) => pct(x, 0)} /></span>}
          sub={roe.sentence || undefined} />
      </div>
      <SeeMore>
        <div className="flex flex-col gap-4">
          {([[L('Profit after the cost of goods (gross margin)', 'Laba setelah biaya barang (margin kotor)'), 'gross_margin', 0.4, 0.2],
            [L('Profit from the main business (operating margin)', 'Laba dari bisnis utama (margin operasi)'), 'operating_margin', 0.15, 0.05],
            [L('Profit on everything it owns (ROA)', 'Laba dari semua aset (ROA)'), 'roa', 0.08, 0.03],
            [L('Profit on all money invested (ROIC)', 'Laba dari semua modal (ROIC)'), 'roic', 0.12, 0.06]] as const).map(([l, k, g, o]) => (
            <Row key={k} label={l} value={<span className="inline-flex items-center gap-2">{lvl(k, g, o)}<Val v={r[k]} f={(x) => pct(x, 1)} /></span>} />
          ))}
        </div>
      </SeeMore>
    </>
  )
}

function Earnings({ d, rate }: { d: any; rate: number }) {
  const L = useL()
  const up = d.upcoming?.value
  const hist = (d.history?.items ?? []).filter((h: any) => h.eps_reported != null).slice(-8)
  const br = d.beat_rate_8?.value
  const tag = (r: string) => r === 'beat' ? L('Beat', 'Di atas') : r === 'miss' ? L('Missed', 'Di bawah') : L('Met', 'Sesuai')
  return (
    <>
      <p className="t-label-m text-navy m-0">
        {br ? L(`Profit per share beat what analysts expected in ${br.beats} of the last ${br.quarters} quarters.`,
          `Laba per saham di atas perkiraan analis pada ${br.beats} dari ${br.quarters} kuartal terakhir.`) : L('No earnings history yet.', 'Belum ada riwayat laba.')}
      </p>
      {hist.length > 0 && (
        <>
          <div className="flex flex-wrap gap-1.5 mt-3">
            {hist.map((h: any, i: number) => (
              <span key={i} className={`rounded-full px-2 py-0.5 t-action-b ${h.result === 'beat' ? 'bg-up-bg text-[#048a62]' : h.result === 'miss' ? 'bg-down-bg text-down' : 'bg-lgrey text-dgrey'}`}>
                {String(h.quarter ?? '').replace(' FY', "'")} {tag(h.result)}
              </span>
            ))}
          </div>
          <ChartBox h={160}>
            <BarChart data={hist.map((h: any) => ({ ...h, exp: h.eps_estimate != null ? h.eps_estimate * rate : null, act: h.eps_reported * rate }))}
              margin={{ top: 8, right: 0, left: -4, bottom: 0 }} barGap={1}>
              <XAxis dataKey="quarter" tick={axisTick} axisLine={false} tickLine={false} interval={0} tickFormatter={(l) => tick(l ?? '')} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={(v) => rpShort(v, 0).replace('Rp ', '')} />
              <ReferenceLine y={0} stroke={C.grey} />
              <TapTip fmt={(v) => `Rp ${num(v)}`} />
              <Bar isAnimationActive={false} dataKey="exp" name={L('Expected', 'Perkiraan')} fill={C.grey2} radius={[3, 3, 0, 0]} />
              <Bar isAnimationActive={false} dataKey="act" name={L('Actual', 'Aktual')} radius={[3, 3, 0, 0]}>
                {hist.map((h: any, i: number) => <Cell key={i} fill={h.result === 'miss' ? C.red : h.result === 'beat' ? C.green : C.navy} />)}
              </Bar>
            </BarChart>
          </ChartBox>
          <Legend items={[[L('Expected profit per share', 'Perkiraan laba per saham'), C.grey2], [L('Beat', 'Di atas'), C.green], [L('Missed', 'Di bawah'), C.red]]} />
        </>
      )}
      <div className="rounded-xl bg-lgrey p-3 mt-4">
        <div className="t-label text-navy">{L('Next earnings report', 'Laporan laba berikutnya')} <Badge tag={d.upcoming?.license_tag} /></div>
        {up ? <div className="t-label-m text-navy mt-1">{dateShort(up.date)}{up.timing ? ` · ${up.timing}` : ''}</div>
          : <div className="mt-1 t-label-m text-dgrey">{L('No date announced yet.', 'Tanggal belum diumumkan.')}</div>}
      </div>
      <SeeMore>
        <div className="flex flex-col gap-3">
          {up?.eps_estimate != null && <Row label={L('Expected profit per share', 'Perkiraan laba per saham')} value={rp(up.eps_estimate, rate)} />}
          {up?.revenue_estimate != null && <Row label={L('Expected sales', 'Perkiraan penjualan')} value={rpS(up.revenue_estimate, rate)} />}
          {up?.analysts != null && <Row label={L('Analysts making estimates', 'Analis yang membuat perkiraan')} value={num(up.analysts)} />}
          <Row label={L('Typical price move after a report', 'Gerak harga biasa setelah laporan')} value={<Val v={d.typical_move} f={(x) => `±${pct(x, 1)}`} />} />
        </div>
      </SeeMore>
    </>
  )
}
