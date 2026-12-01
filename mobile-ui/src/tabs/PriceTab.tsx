// Price: "Is the price expensive?" (beginner audit, Nov 2026)
// A 3-position slider (cheaper / usual / pricier than its own 5 years), a small table of similar companies,
// analysts' targets as a range (clearly labelled as opinions), and the estimates under a closed card.
import { Line, LineChart, ReferenceArea, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ep, usePrefetchAI, useData, useSettings, type V } from '../lib/data'
import { dateShort, num, pct, pctSigned, rp, rpS } from '../lib/format'
import { useL, useT } from '../lib/i18n'
import { AIInsight } from '../components/AIInsight'
import { peSentence } from '../lib/insights'
import { C, ChartBox, TapTip, axisTick } from '../components/charts'
import { Answer, Badge, DataCard, Empty, NA, Row, SeeMore, Val } from '../components/ui'

const x1 = (v: number) => `${num(v, 1)}x`

export function PriceTab({ rate, priceUsd }: { rate: number; priceUsd: number | null }) {
  usePrefetchAI(['valuation'])
  const t = useT()
  const L = useL()
  const s = useSettings()
  const val = useData<any>(ep.valuation)
  const rat = useData<any>(ep.ratios)
  const sum = useData<any>(ep.summary)

  return (
    <>
      <AIInsight tab="valuation" standalone />

      {/* Is the price expensive? */}
      <DataCard q={val} title={L('Is the price expensive?', 'Apakah harganya mahal?')} info="pe" h={240}>
        {(d) => {
          // P/E when the company makes a profit; otherwise price vs sales (works for loss-making companies too)
          const usePs = d.history_stats?.pe?.value == null || rat.data?.pe?.value == null
          const key = usePs ? 'ps' : 'pe'
          const pe = d.history_stats?.[key]?.value
          const now = rat.data?.[key]?.value as number | null | undefined
          const peer = d.peer_medians?.value?.[key] as number | null | undefined
          const hist = (d.history_weekly?.items ?? []).filter((h: any) => h[key] != null)
          if (!pe || now == null) return (
            <>
              <Answer>{peSentence(null, s.ticker, s.lang)}</Answer>
              <NA reason={rat.data?.pe?.na_reason ?? L('Needs a positive yearly profit', 'Butuh laba tahunan yang positif')} />
            </>
          )
          const p = Math.max(0, Math.min(1, pe.percentile))
          const zone = p >= 0.8 ? 2 : p <= 0.2 ? 0 : 1
          const words = [L('Cheaper than usual', 'Lebih murah dari biasa'), L('About usual', 'Sekitar biasanya'), L('Pricier than usual', 'Lebih mahal dari biasa')]
          const yrs = hist.length > 1 ? Math.round((Date.now() - new Date(hist[0].date).getTime()) / (365.25 * 864e5)) : 5
          const span = yrs >= 5 ? L('the last 5 years', '5 tahun terakhir') : L(`its ${Math.max(1, yrs)} years since listing`, `${Math.max(1, yrs)} tahun sejak melantai`)
          return (
            <>
              <Answer>{L(`${words[zone]} compared with ${span}.`, `${words[zone]} dibanding ${span}.`)}</Answer>
              <p className="t-label-m text-navy m-0">
                {usePs ? peSentence(null, s.ticker, s.lang) + ' ' + L(`Today the company is valued at ${x1(now)} its yearly sales; usually ${x1(pe.median)}`, `Hari ini perusahaan dinilai ${x1(now)} penjualan tahunannya; biasanya ${x1(pe.median)}`)
                  : peSentence(now, s.ticker, s.lang) + ' ' + L(`Usually it was ${x1(pe.median)}`, `Biasanya ${x1(pe.median)}`)}
                {peer ? L(`; similar companies are at ${x1(peer)}.`, `; perusahaan sejenis di ${x1(peer)}.`) : '.'}
              </p>
              {/* 3-zone slider */}
              <div className="mt-5">
                <div className="relative flex h-2.5 rounded-full overflow-hidden">
                  <div className="bg-up flex-1" /><div className="bg-grey2 flex-[3]" /><div className="bg-down flex-1" />
                </div>
                <div className="relative h-4"><span className="absolute -top-1 -translate-x-1/2 text-navy text-xs" style={{ left: `${p * 100}%` }}>▲</span></div>
                <div className="flex justify-between t-action text-dgrey">
                  {words.map((w, i) => <span key={w} className={i === zone ? 'text-navy font-bold' : ''}>{w}</span>)}
                </div>
              </div>
              {hist.length > 10 && (
                <div className="mt-5">
                  <div className="t-label text-navy">{usePs ? L('Price vs sales over time', 'Harga vs penjualan dari waktu ke waktu') : L('Price vs profit over time', 'Harga vs laba dari waktu ke waktu')}</div>
                  <ChartBox h={150}>
                    <LineChart data={hist} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
                      <ReferenceArea y1={Math.max(pe.low, pe.median - pe.std)} y2={Math.min(pe.high, pe.median + pe.std)} fill={C.purple} fillOpacity={0.07} />
                      <ReferenceLine y={pe.median} stroke={C.purple} strokeDasharray="4 3" label={{ value: L('usual', 'biasa'), fill: C.purple, fontSize: 10, position: 'insideTopLeft' }} />
                      <XAxis dataKey="date" tick={axisTick} tickFormatter={(x) => String(x).slice(0, 4)} interval="preserveStartEnd" minTickGap={40} axisLine={false} tickLine={false} />
                      <YAxis tick={axisTick} axisLine={false} tickLine={false} width={44} />
                      <TapTip fmt={(v) => x1(v)} />
                      <Line isAnimationActive={false} dataKey={key} name={usePs ? 'P/S' : 'P/E'} stroke={C.navy} strokeWidth={2} dot={false} />
                    </LineChart>
                  </ChartBox>
                </div>
              )}
              <p className="t-action text-dgrey mt-2 mb-0">{L('"Usual" = the middle value of the last 5 years. A high price can mean investors expect strong growth.', '"Biasa" = nilai tengah 5 tahun terakhir. Harga tinggi bisa berarti investor mengharapkan pertumbuhan kuat.')}</p>
            </>
          )
        }}
      </DataCard>

      {/* Similar companies */}
      <DataCard q={val} title={L('Compared with similar companies', 'Dibanding perusahaan sejenis')} info="peers">
        {(d) => <Peers d={d} ratios={rat.data} ticker={s.ticker} />}
      </DataCard>

      {/* Analysts' price targets (opinions) */}
      <DataCard q={val} title={L("Analysts' price targets (opinions)", 'Target harga analis (opini)')} info="target_upside">
        {(d) => {
          const tg = d.analyst_targets?.value
          if (!tg || priceUsd == null) return <Empty icon="chart">{L('No analyst price targets for this stock.', 'Tidak ada target harga analis untuk saham ini.')}</Empty>
          return <TargetRange low={tg.low} mean={tg.mean} high={tg.high} cur={priceUsd} rate={rate} tag={d.analyst_targets.license_tag} />
        }}
      </DataCard>

      {/* Estimates and expert ratios: closed by default */}
      <DataCard q={val} title={L('Estimates based on assumptions', 'Perkiraan berdasarkan asumsi')} info="dcf" defaultOpen={false}>
        {(d) => (
          <>
            <FairValue d={d} rate={rate} priceUsd={priceUsd} />
            <SeeMore label={L('More price measures', 'Ukuran harga lainnya')}>
              <div className="flex flex-col gap-4">
                <Row label={L('Company value (market cap)', 'Nilai perusahaan (kapitalisasi pasar)')} value={<Val v={sum.data?.header?.market_cap} f={(x) => rpS(x, rate)} />} />
                <Row label={L('Price vs sales (P/S)', 'Harga vs penjualan (P/S)')} value={<Val v={rat.data?.ps} f={x1} />} />
                <Row label={L('Price vs book value (P/B)', 'Harga vs nilai buku (P/B)')} value={<Val v={rat.data?.pb} f={x1} />} />
                <Row label="EV/EBITDA" value={<Val v={rat.data?.ev_ebitda} f={x1} />} />
                <Row label={L('Cash left over vs price (FCF yield)', 'Sisa kas vs harga (FCF yield)')} value={<Val v={rat.data?.fcf_yield} f={(x) => pct(x)} />} />
              </div>
            </SeeMore>
          </>
        )}
      </DataCard>
      <p className="t-action text-dgrey m-0 px-1">{t('estimate')}</p>
    </>
  )
}

/* ---------- Similar companies: P/E, sales growth, profit margin ---------- */
function Peers({ d, ratios, ticker }: { d: any; ratios: any; ticker: string }) {
  const L = useL()
  const items = (d.peers?.items ?? []).filter((p: any) => p.ticker !== ticker).slice(0, 4)
  if (!d.peers?.available || !items.length) return <NA reason={d.peers?.na_reason ?? L('No similar companies found', 'Tidak ada perusahaan sejenis')} />
  const me = { ticker, pe: ratios?.pe?.value, revenue_growth: ratios?.revenue_yoy?.value, net_margin: ratios?.net_margin?.value }
  const rows = [me, ...items]
  const cell = (v: number | null | undefined, f: (x: number) => string) => v == null ? '—' : f(v)
  return (
    <>
      <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 gap-y-2 items-center">
        <span className="t-action-b text-dgrey" />
        <span className="t-action-b text-dgrey text-right">{L('Price vs profit', 'Harga vs laba')}</span>
        <span className="t-action-b text-dgrey text-right">{L('Sales growth', 'Pertumbuhan')}</span>
        <span className="t-action-b text-dgrey text-right">{L('Profit / Rp 100', 'Laba / Rp 100')}</span>
        {rows.map((r: any, i: number) => (
          <div key={r.ticker} className="contents">
            <span className={`t-label ${i === 0 ? 'text-purple' : 'text-navy'}`}>{r.ticker}</span>
            <span className="t-label-m text-navy text-right">{cell(r.pe, x1)}</span>
            <span className={`t-label-m text-right ${r.revenue_growth == null ? 'text-grey' : r.revenue_growth >= 0 ? 'text-[#048a62]' : 'text-down'}`}>{cell(r.revenue_growth, (x) => pctSigned(x * 100, 0))}</span>
            <span className="t-label-m text-navy text-right">{cell(r.net_margin, (x) => `Rp ${num(x * 100, 0)}`)}</span>
          </div>
        ))}
      </div>
      <p className="t-action text-dgrey mt-3 mb-0">{L('Similar = same industry. Their numbers come from Yahoo Finance.', 'Sejenis = industri yang sama. Angka mereka dari Yahoo Finance.')} <Badge tag={d.peers.license_tag} /></p>
    </>
  )
}

/* ---------- Analysts' targets as one range bar against today's price ---------- */
function TargetRange({ low, mean, high, cur, rate, tag }: { low: number; mean: number; high: number; cur: number; rate: number; tag?: string | null }) {
  const L = useL()
  const lo = Math.min(low, cur) * 0.97, hi = Math.max(high, cur) * 1.03
  const pos = (x: number) => `${((x - lo) / (hi - lo)) * 100}%`
  const diff = (mean / cur - 1) * 100
  return (
    <>
      <p className="t-body text-navy m-0">
        {L(`Analysts' average target is ${rp(mean, rate)}, ${pctSigned(diff, 0)} from today. Their range: ${rpS(low, rate)} to ${rpS(high, rate)}.`,
          `Target rata-rata analis ${rp(mean, rate)}, ${pctSigned(diff, 0)} dari hari ini. Rentangnya: ${rpS(low, rate)} sampai ${rpS(high, rate)}.`)}
      </p>
      <div className="relative h-14 mt-4">
        <div className="absolute top-6 h-2 rounded-full bg-lavender" style={{ left: pos(low), right: `calc(100% - ${pos(high)})` }} />
        <span className="absolute top-[18px] size-4 -translate-x-1/2 rounded-full bg-purple border-2 border-white" style={{ left: pos(mean) }} title="mean" />
        <span className="absolute top-[14px] h-6 w-0.5 -translate-x-1/2 bg-ink" style={{ left: pos(cur) }} />
        <span className="absolute top-0 -translate-x-1/2 t-action-b text-navy whitespace-nowrap" style={{ left: pos(cur) }}>{L('Today', 'Hari ini')}</span>
        <span className="absolute top-10 -translate-x-1/2 t-action text-purple whitespace-nowrap" style={{ left: pos(mean) }}>{L('Average', 'Rata-rata')}</span>
      </div>
      <div className="flex justify-between t-action text-dgrey"><span>{L('Lowest', 'Terendah')} {rpS(low, rate)}</span><span>{L('Highest', 'Tertinggi')} {rpS(high, rate)}</span></div>
      <p className="t-action text-down mt-3 mb-0">{L("Targets are Wall Street analysts' opinions, not Nanovest's, and they are often wrong.", 'Target adalah opini analis Wall Street, bukan Nanovest, dan sering meleset.')} <Badge tag={tag} /></p>
    </>
  )
}

/* ---------- Estimates: Graham number and DCF scenarios against today's price ---------- */
function FairValue({ d, rate, priceUsd }: { d: any; rate: number; priceUsd: number | null }) {
  const L = useL()
  const sc = d.dcf?.scenarios ?? {}
  const items: { label: string; v: V | undefined; color: string }[] = [
    { label: L('From future cash, careful (DCF bear)', 'Dari kas masa depan, hati-hati (DCF buruk)'), v: sc.Bear, color: C.red },
    { label: L('From future cash, middle (DCF base)', 'Dari kas masa depan, tengah (DCF dasar)'), v: sc.Base, color: C.purple },
    { label: L('From future cash, hopeful (DCF bull)', 'Dari kas masa depan, optimis (DCF baik)'), v: sc.Bull, color: C.green },
    { label: L('From profit and assets (Graham number)', 'Dari laba dan aset (angka Graham)'), v: d.graham_number, color: C.blue },
  ]
  if (priceUsd == null) return <NA reason={L('Price not available', 'Harga tidak tersedia')} />
  const vals = items.map((i) => (i.v?.value as number | null) ?? null).filter((x): x is number => x != null && x > 0)
  const max = Math.max(priceUsd, ...vals) * 1.08
  const pos = (x: number) => `${Math.min(100, (x / max) * 100)}%`
  return (
    <>
      <p className="t-label-m text-navy m-0">{L('These are guesses from formulas, not predictions. Small changes in the assumptions change them a lot.', 'Ini tebakan dari rumus, bukan prediksi. Perubahan kecil pada asumsi mengubahnya banyak.')}</p>
      <div className="flex flex-col gap-4 mt-4">
        <FvRow label={L("Today's price", 'Harga hari ini')} value={rp(priceUsd, rate)} pos={pos(priceUsd)} color={C.ink} bold />
        {items.map((i) => {
          const x = i.v?.value as number | null | undefined
          return x != null && x > 0 ? (
            <FvRow key={i.label} label={i.label} value={rp(x, rate)} pos={pos(x)} color={i.color} diff={pctSigned((x / priceUsd - 1) * 100, 0)} up={x >= priceUsd} />
          ) : (
            <div key={i.label} className="flex justify-between gap-3"><span className="t-label-m text-navy">{i.label}</span><NA reason={i.v?.na_reason ?? i.v?.note ?? d.dcf?.na_reason} /></div>
          )
        })}
      </div>
      {d.dcf?.assumptions && (
        <p className="t-action text-dgrey mt-4 mb-0">
          {L(`Assumes cash grows ${pct(d.dcf.assumptions.growth, 1)} a year (${d.dcf.assumptions.growth_source}), discount rate ${pct(d.dcf.assumptions.discount_rate, 0)}. Updated ${dateShort(d.analyst_targets?.as_of)}.`,
            `Asumsi kas tumbuh ${pct(d.dcf.assumptions.growth, 1)} per tahun (${d.dcf.assumptions.growth_source}), tingkat diskonto ${pct(d.dcf.assumptions.discount_rate, 0)}. Diperbarui ${dateShort(d.analyst_targets?.as_of)}.`)}
        </p>
      )}
    </>
  )
}

function FvRow({ label, value, pos, color, diff, up, bold }: { label: string; value: string; pos: string; color: string; diff?: string; up?: boolean; bold?: boolean }) {
  return (
    <div>
      <div className="flex justify-between gap-2">
        <span className={`${bold ? 't-label' : 't-label-m'} text-navy`}>{label}</span>
        <span className="t-label text-navy whitespace-nowrap">{value}
          {diff && <span className={`ml-1.5 t-action-b ${up ? 'text-[#048a62]' : 'text-down'}`}>{diff}</span>}</span>
      </div>
      <div className="relative h-2 rounded-full bg-grey2 mt-1.5">
        <div className="absolute left-0 top-0 h-2 rounded-full" style={{ width: pos, background: color, opacity: bold ? 1 : 0.85 }} />
      </div>
    </div>
  )
}
