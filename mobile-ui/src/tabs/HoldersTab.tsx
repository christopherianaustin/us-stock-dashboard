// Owners section (SPEC 17.5, simplified in the Nov 2026 beginner audit): who owns the stock and who has been buying
// or selling, from official SEC filings. One "who owns it" card with a trend, the 5 biggest funds, the insider summary
// in one sentence, and the expert details (13F counts, 5% owners, short interest) under "See more".
import { useState } from 'react'
import { Cell, Line, LineChart, Pie, PieChart, XAxis, YAxis } from 'recharts'
import { ep, usePrefetchAI, useData, useSettings } from '../lib/data'
import { dateShort, num, pct, rpS, shortNum } from '../lib/format'
import { useL } from '../lib/i18n'
import { AIInsight } from '../components/AIInsight'
import { C, ChartBox, TapTip, axisTick } from '../components/charts'
import { Answer, Badge, Card, Empty, ErrorLine, NA, Pills, Row, SeeMore, Skeleton, ToneChip, Updated, type SheetContent } from '../components/ui'

export type HoldersPageKind = 'holders' | 'insiders'

/** "as of 30 Jun 2026" next to a card title: 13F fund data is up to 45 days late, so the date must be easy to see. */
const AsOf = ({ date }: { date?: string | null }) => {
  const L = useL()
  return date ? <span className="t-action-b text-dgrey bg-lgrey rounded-full px-2 py-0.5 whitespace-nowrap">{L('as of', 'per')} {dateShort(date)}</span> : null
}

const STATUS_ID: Record<string, string> = {
  New: 'Baru', Added: 'Menambah', Reduced: 'Mengurangi', 'Sold out': 'Terjual habis', 'No change': 'Tetap',
  'New filer': 'Pelapor baru', 'Not filed yet': 'Belum melapor', 'Partial filing': 'Laporan sebagian',
}
const tone = (s: string) => (s === 'New' || s === 'Added' ? 'good' : s === 'Reduced' || s === 'Sold out' ? 'watch' : 'neutral') as 'good' | 'watch' | 'neutral'
const shares = (v?: number | null) => v == null ? '—' : shortNum(v, Math.abs(v) >= 1e9 ? 2 : 1)
const signed = (v?: number | null) => v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${shares(Math.abs(v))}`
const money = (usd: number | null | undefined, rate: number) => usd == null ? '—' : `${usd < 0 ? '−' : ''}${rpS(Math.abs(usd), rate)}`

function useInfo(): SheetContent {
  const L = useL()
  return {
    title: L('About this data', 'Tentang data ini'),
    what: L('13F data is reported up to 45 days after each quarter ends, so it can be out of date. It only shows long positions of funds managing over $100 million.',
      'Data 13F dilaporkan paling lambat 45 hari setelah kuartal berakhir, jadi bisa sudah lama. Data ini hanya menunjukkan posisi beli (long) dana yang mengelola lebih dari $100 juta.'),
    how: L('Insiders sell shares for many reasons, such as taxes, diversification or pre-planned 10b5-1 plans. Open-market buys are less common.',
      'Orang dalam menjual saham karena banyak alasan, misalnya pajak, diversifikasi, atau rencana 10b5-1 yang sudah dijadwalkan. Pembelian di pasar lebih jarang terjadi.'),
    good_bad: L('US markets do not publish broker buy and sell summaries. This section uses official SEC filings instead.',
      'Bursa AS tidak menerbitkan ringkasan beli dan jual per broker. Bagian ini memakai laporan resmi SEC sebagai gantinya.'),
  }
}

export function HoldersTab({ rate, onSeeAll }: { rate: number; onSeeAll: (k: HoldersPageKind) => void }) {
  usePrefetchAI(['holders'])
  const q = useData<any>(ep.holders)
  if (q.loading) return <><Skeleton h={180} /><Skeleton h={220} /><Skeleton h={200} /></>
  if (q.error || !q.data) return <section className="bg-white rounded-2xl shadow-card p-4"><ErrorLine onRetry={q.retry} detail={q.error} kind={q.errKind} /></section>
  const d = q.data
  return (
    <>
      <AIInsight tab="holders" standalone />
      <WhoOwns d={d} />
      <Insiders d={d} rate={rate} onSeeAll={() => onSeeAll('insiders')} />
      <TopHolders d={d} onSeeAll={() => onSeeAll('holders')} />
      <MoreOwners d={d} />
    </>
  )
}

const OWN_ID: Record<string, string> = { Institutions: 'Big funds', Insiders: 'Insiders', Other: 'Everyone else', 'Insiders and other': 'Insiders and everyone else' }
const OWN_ID_ID: Record<string, string> = { Institutions: 'Dana besar', Insiders: 'Orang dalam', Other: 'Lainnya', 'Insiders and other': 'Orang dalam & lainnya' }

/** Who owns it: donut (big funds / insiders / everyone else) plus the big funds' share over the last 8 quarters. */
function WhoOwns({ d }: { d: any }) {
  const L = useL()
  const { lang } = useSettings()
  const info = useInfo()
  const b = d.ownership_breakdown
  const f = d.data_freshness ?? {}
  const colors = [C.purple, C.blue, C.grey2]
  const pie = b?.value ? Object.entries(b.value as Record<string, number>).map(([name, value]) => ({ name, value: Math.max(0, value) })) : []
  const trend = ((d.institutional_flow?.items ?? []) as any[]).filter((q) => q.pct_outstanding != null)
    .map((q) => ({ q: String(q.period).slice(0, 7), v: Math.min(100, q.pct_outstanding) }))
  const first = trend[0]?.v, last = trend[trend.length - 1]?.v
  const s = d.snapshot ?? {}
  const ch = s.holders_13f_change?.value
  return (
    <Card title={L('Who owns the stock', 'Siapa pemilik saham')} info={info} extra={<AsOf date={f.latest_13f_quarter} />}>
      {trend.length > 2 && first != null && last != null && <Answer>
        {L(`Big investment funds own ${num(last, 0)}% of the shares, ${Math.abs(last - first) < 1 ? 'about the same as' : last > first ? 'up from' : 'down from'} ${num(first, 0)}% two years ago.`,
          `Dana investasi besar memiliki ${num(last, 0)}% saham, ${Math.abs(last - first) < 1 ? 'hampir sama dengan' : last > first ? 'naik dari' : 'turun dari'} ${num(first, 0)}% dua tahun lalu.`)}
      </Answer>}
      {pie.length ? (
        <div className="flex items-center gap-4">
          <div className="size-[120px] shrink-0">
            <PieChart width={120} height={120}>
              <Pie data={pie} dataKey="value" innerRadius={36} outerRadius={56} startAngle={90} endAngle={-270} stroke="none" isAnimationActive={false}>
                {pie.map((_, i) => <Cell key={i} fill={colors[i % 3]} />)}
              </Pie>
            </PieChart>
          </div>
          <div className="flex flex-col gap-2 min-w-0">
            {pie.map((x, i) => (
              <div key={x.name} className="flex items-center gap-2 t-label-m text-navy">
                <span className="size-2.5 rounded-sm shrink-0" style={{ background: colors[i % 3] }} />{lang === 'id' ? OWN_ID_ID[x.name] ?? x.name : OWN_ID[x.name] ?? x.name}<b className="ml-auto pl-2">{num(x.value, 1)}%</b>
              </div>
            ))}
            <Badge tag={b.license_tag} />
          </div>
        </div>
      ) : <NA reason={b?.na_reason} />}
      {trend.length > 2 && first != null && last != null && (
        <>
          <div className="t-label text-navy mt-4">{L("Big funds' share over 2 years", 'Porsi dana besar selama 2 tahun')}</div>
          <ChartBox h={90}>
            <LineChart data={trend} margin={{ top: 6, right: 4, left: -24, bottom: 0 }}>
              <XAxis dataKey="q" tick={axisTick} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={40} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} domain={['dataMin - 3', 'dataMax + 3']} width={40} tickFormatter={(v) => `${Math.round(v)}%`} />
              <TapTip fmt={(v) => `${num(v, 1)}%`} />
              <Line isAnimationActive={false} dataKey="v" name={L('Big funds', 'Dana besar')} stroke={C.purple} strokeWidth={2} dot={false} />
            </LineChart>
          </ChartBox>
        </>
      )}
      <SeeMore>
        <div className="flex flex-col gap-3">
          <Row label={L('Number of big funds holding it (13F)', 'Jumlah dana besar yang memegang (13F)')} value={s.holders_13f?.value != null ? num(s.holders_13f.value) : '—'}
            sub={ch != null ? L(`${ch > 0 ? '+' : ''}${num(ch)} vs the quarter before`, `${ch > 0 ? '+' : ''}${num(ch)} vs kuartal sebelumnya`) : undefined} />
          <Row label={L('Share held by the 10 biggest funds', 'Porsi 10 dana terbesar')} value={d.concentration_top10_pct?.value != null ? `${num(d.concentration_top10_pct.value, 1)}%` : '—'} />
        </div>
      </SeeMore>
      <Updated extra={`${L('Big funds', 'Dana besar')}: ${f.latest_13f_quarter ? dateShort(f.latest_13f_quarter) : 'N/A'}${f.latest_13f_quarter && f.latest_13f_quarter_complete === false ? L(' (incomplete)', ' (belum lengkap)') : ''} · ${L('reported up to 45 days late', 'dilaporkan hingga 45 hari kemudian')} · ${L('Insiders', 'Orang dalam')}: ${f.latest_form4_filing ? dateShort(f.latest_form4_filing) : 'N/A'}`} />
    </Card>
  )
}

/** Expert details: owners of 5% or more and short interest. */
function MoreOwners({ d }: { d: any }) {
  const L = useL()
  const snt = useData<any>(ep.sentiment)
  const owners = d.big_owners?.items ?? []
  const sh = snt.data?.short_interest?.value
  return (
    <Card title={L('More about the owners', 'Lebih lanjut tentang pemilik')} defaultOpen={false}>
      <div className="t-label text-navy">{L('Owners of 5% or more', 'Pemilik 5% atau lebih')}</div>
      {owners.length ? (
        <div className="flex flex-col gap-3 mt-2">
          {owners.map((o: any) => (
            <Row key={o.owner + o.filed} label={<span className="t-label-m">{o.owner}</span>} value={`${num(o.pct, 2)}%`}
              sub={`${o.type === '13D' ? L('May try to influence the company (13D)', 'Mungkin ingin memengaruhi perusahaan (13D)') : L('Passive investor (13G)', 'Investor pasif (13G)')} · ${dateShort(o.filed)}${o.share_class && !/common/i.test(o.share_class) ? ` · ${o.share_class}` : ''}`} />
          ))}
        </div>
      ) : <p className="t-label-m text-dgrey mt-1 mb-0">{L('None found in the SEC filings since 2025.', 'Tidak ditemukan di laporan SEC sejak 2025.')}</p>}
      <div className="t-label text-navy mt-5">{L('Investors betting the price falls (short interest)', 'Investor yang bertaruh harga turun (short interest)')}</div>
      {sh ? (
        <div className="flex flex-col gap-3 mt-2">
          <Row label={L('Share of tradable shares sold short', 'Porsi saham beredar yang di-short')} value={sh.pct_float != null ? pct(sh.pct_float, 1) : '—'} />
          <Row label={L('Days of normal trading to buy them back', 'Hari perdagangan normal untuk menutupnya')} value={sh.days_to_cover != null ? num(sh.days_to_cover, 1) : '—'} />
          <p className="t-action text-dgrey m-0">{L('Under 5% is normal. Above 20% means many investors expect a fall.', 'Di bawah 5% itu normal. Di atas 20% berarti banyak investor memperkirakan penurunan.')} <Badge tag={snt.data?.short_interest?.license_tag} /></p>
        </div>
      ) : <div className="mt-1"><NA reason={snt.data?.short_interest?.na_reason} /></div>}
    </Card>
  )
}

function HolderRow({ h, full = false, extra }: { h: any; full?: boolean; extra?: string }) {
  const L = useL()
  return (
    <div className="flex items-start gap-3 py-1">
      <div className="flex-1 min-w-0">
        <div className="t-label text-navy truncate">{h.display_name ?? h.name}</div>
        <div className="t-action text-dgrey mt-0.5">
          {shares(h.shares)} {L('shares', 'saham')}{full && h.change_shares != null ? ` · ${signed(h.change_shares)}` : ''}{extra ? ` · ${extra}` : ''}
        </div>
      </div>
      <div className="flex flex-col items-end gap-1 shrink-0">
        <span className="t-link text-navy">{h.pct_outstanding != null ? `${num(h.pct_outstanding, 2)}%` : '—'}</span>
        <ToneChip tone={tone(h.status)}>{L(h.status, STATUS_ID[h.status] ?? h.status)}</ToneChip>
      </div>
    </div>
  )
}

function TopHolders({ d, onSeeAll }: { d: any; onSeeAll: () => void }) {
  const L = useL()
  const top = d.top_holders
  const fb = d.fallback_top_institutions
  return (
    <Card title={L('Biggest fund owners', 'Dana pemilik terbesar')} info="holders_13f" extra={top?.available ? <AsOf date={top.as_of} /> : undefined}>
      {top?.available ? (
        <>
          <div className="flex flex-col divide-y divide-lgrey">{top.items.slice(0, 5).map((h: any) => <HolderRow key={h.cik} h={h} />)}</div>
          <p className="t-action text-dgrey mt-2 mb-0">{L(`Quarter ending ${dateShort(top.as_of)}. % = share of all the company's shares.`, `Kuartal yang berakhir ${dateShort(top.as_of)}. % = porsi dari seluruh saham perusahaan.`)} <Badge tag={top.license_tag} /></p>
          <button type="button" onClick={onSeeAll} className="mt-3 w-full h-10 rounded-full bg-white border border-grey2 t-label text-navy cursor-pointer">
            {L(`See all ${top.items.length}`, `Lihat semua ${top.items.length}`)}
          </button>
        </>
      ) : fb?.available ? (
        <>
          <div className="flex flex-col gap-3">{fb.items.slice(0, 5).map((h: any) => <Row key={h.holder} label={<span className="t-label-m">{h.holder}</span>} value={h.pct_outstanding != null ? `${num(h.pct_outstanding, 2)}%` : '—'} />)}</div>
          <p className="t-action text-dgrey mt-2 mb-0">{L('From Yahoo Finance (SEC 13F data not available).', 'Dari Yahoo Finance (data 13F SEC tidak tersedia).')} <Badge tag={fb.license_tag} /></p>
        </>
      ) : <NA reason={top?.na_reason} />}
    </Card>
  )
}

function Insiders({ d, rate, onSeeAll }: { d: any; rate: number; onSeeAll: () => void }) {
  const L = useL()
  const [w, setW] = useState<'3m' | '6m' | '12m'>('6m')
  const sm = d.insider_summary
  const s = sm?.value?.[w]
  const lb = d.insider_last_buy?.value
  const cl = d.insider_clusters?.items ?? []
  const n = d.insider_transactions_total ?? 0
  const six = sm?.value?.['6m']
  return (
    <Card title={L('Are company insiders buying or selling?', 'Apakah orang dalam membeli atau menjual?')} info="insider_net">
      {!s ? <NA reason={sm?.na_reason} /> : (
        <>
          {six && <Answer>{insiderAnswer(six, rate, L)}</Answer>}
          <p className="t-action text-dgrey mt-0 mb-3">{L('Most insider sales are routine (taxes, pre-planned sales). Purchases are rarer.', 'Kebanyakan penjualan orang dalam rutin (pajak, penjualan terjadwal). Pembelian lebih jarang.')}</p>
          <Pills small label={L('Period', 'Periode')} value={w} onChange={setW}
            options={[{ key: '3m', label: L('3 months', '3 bulan') }, { key: '6m', label: L('6 months', '6 bulan') }, { key: '12m', label: L('12 months', '12 bulan') }]} />
          <div className="flex flex-col gap-3 mt-4">
            <Row label={L('Open-market buys', 'Pembelian di pasar')} value={<span className="text-up">{money(s.buy_value, rate)}</span>} sub={L(`${s.buy_count} trades`, `${s.buy_count} transaksi`)} />
            <Row label={L('Open-market sales', 'Penjualan di pasar')} value={<span className="text-down">{money(s.sale_value, rate)}</span>} sub={L(`${s.sale_count} trades`, `${s.sale_count} transaksi`)} />
            <Row label={L('Net', 'Bersih')} value={money(s.net_value, rate)} />
            <Row label={L('Buyers vs sellers', 'Pembeli vs penjual')} value={`${s.buyers} vs ${s.sellers}`} />
            <Row label={L('Pre-planned sales (10b5-1)', 'Penjualan terencana (10b5-1)')} value={s.planned_sale_pct == null ? '—' : `${num(s.planned_sale_pct, 0)}%`} />
          </div>
          <p className="t-action text-dgrey mt-3 mb-0">
            {lb ? L(`Most recent open-market buy: ${lb.insider}, ${dateShort(lb.date)}, ${money(lb.value, rate)}.`,
              `Pembelian di pasar terakhir: ${lb.insider}, ${dateShort(lb.date)}, ${money(lb.value, rate)}.`)
              : L('No open-market buys in the last 24 months.', 'Tidak ada pembelian di pasar dalam 24 bulan terakhir.')}
            {cl.length ? L(` Cluster buying: ${cl.length} time(s).`, ` Pembelian berkelompok: ${cl.length} kali.`) : ''}
          </p>
          <p className="t-action text-grey mt-1 mb-0">{L('Grants, option exercises and tax withholding are not counted.', 'Hibah, pelaksanaan opsi, dan pemotongan pajak tidak dihitung.')} <Badge tag={sm.license_tag} /></p>
          {n > 0 && (
            <button type="button" onClick={onSeeAll} className="mt-3 w-full h-10 rounded-full bg-white border border-grey2 t-label text-navy cursor-pointer">
              {L('See all transactions', 'Lihat semua transaksi')}
            </button>
          )}
        </>
      )}
    </Card>
  )
}

/* ---------- "See all" pages ---------- */
export function HoldersPage({ kind, rate, onClose }: { kind: HoldersPageKind; rate: number; onClose: () => void }) {
  const L = useL()
  const { ticker } = useSettings()
  const q = useData<any>(ep.holders)
  const [all, setAll] = useState(false)
  const d = q.data
  const title = kind === 'holders' ? L('Institutional holders', 'Pemegang institusi') : L('Insider transactions', 'Transaksi orang dalam')
  const txs = ((d?.insider_transactions?.items ?? []) as any[]).filter((x) => all || x.market_trade)
  return (
    <div className="fixed inset-0 z-30 bg-white flex flex-col" role="dialog" aria-label={title}>
      <div className="flex items-center gap-3 px-6 h-[58px] shrink-0">
        <button type="button" onClick={onClose} aria-label={L('Back', 'Kembali')} className="size-6 grid place-items-center bg-transparent border-0 p-0 cursor-pointer relative after:absolute after:-inset-2.5">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M20 12H5M11 5l-7 7 7 7" stroke="#082F57" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <span className="t-link text-navy">{ticker} · {title}</span>
      </div>
      <div className="flex-1 overflow-auto px-6 pb-8">
        {q.loading ? <Skeleton h={300} /> : q.error || !d ? <ErrorLine onRetry={q.retry} detail={q.error} kind={q.errKind} /> : kind === 'holders' ? (
          <>
            <p className="t-action text-dgrey mt-0 mb-3">{L(`SEC 13F, quarter ending ${dateShort(d.top_holders?.as_of)}. Change = shares vs the quarter before.`, `13F SEC, kuartal yang berakhir ${dateShort(d.top_holders?.as_of)}. Perubahan = saham dibanding kuartal sebelumnya.`)}</p>
            <div className="flex flex-col divide-y divide-lgrey [&>*]:py-2">
              {(d.top_holders?.items ?? []).map((h: any) => (
                <HolderRow key={h.cik} h={h} full extra={money(h.value, rate)} />
              ))}
            </div>
            {(d.institutions_info?.notes ?? []).map((n: string) => <p key={n} className="t-action text-grey mt-3 mb-0">{n}</p>)}
          </>
        ) : (
          <>
            <Pills small label={L('Show', 'Tampilkan')} value={all ? 'all' : 'market'} onChange={(k) => setAll(k === 'all')}
              options={[{ key: 'market', label: L('Market trades only', 'Hanya transaksi pasar') }, { key: 'all', label: L('All', 'Semua') }]} />
            {!txs.length ? <div className="mt-4"><Empty icon="people">{L('No open-market buys or sales in the last 24 months.', 'Tidak ada pembelian atau penjualan di pasar dalam 24 bulan terakhir.')}</Empty></div> : (
              <div className="flex flex-col divide-y divide-lgrey mt-3">
                {txs.map((x, i) => (
                  <div key={i} className="py-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="t-label text-navy truncate">{x.insider_display ?? x.insider}</div>
                        <div className="t-action text-dgrey truncate">{x.role}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`t-label ${x.kind === 'buy' ? 'text-up' : x.kind === 'sale' ? 'text-down' : 'text-dgrey'}`}>
                          {x.market_trade ? (x.kind === 'buy' ? L('Buy', 'Pembelian') : L('Sale', 'Penjualan')) : L(x.label, x.label_id)}
                        </div>
                        <div className="t-action text-dgrey">{x.value ? money(x.value, rate) : '—'}</div>
                      </div>
                    </div>
                    <div className="t-action text-grey mt-0.5">
                      {dateShort(x.date)} · {x.shares != null ? `${num(x.shares)} ${L('shares', 'saham')}` : '—'}
                      {x.kind === 'sale' && x.plan_10b5_1 ? L(' · Planned in advance (10b5-1)', ' · Terjadwal sebelumnya (10b5-1)') : ''}
                      {x.url ? <> · <a href={x.url} target="_blank" rel="noreferrer noopener" className="text-purple no-underline">SEC</a></> : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {d.insider_transactions_total > (d.insider_transactions?.items ?? []).length &&
              <p className="t-action text-grey mt-3 mb-0">{L(`Showing the latest ${(d.insider_transactions?.items ?? []).length} of ${d.insider_transactions_total} filings rows.`, `Menampilkan ${(d.insider_transactions?.items ?? []).length} terbaru dari ${d.insider_transactions_total} baris.`)}</p>}
          </>
        )}
      </div>
    </div>
  )
}

/** One plain sentence for the last 6 months of open-market insider trades (works for any stock with Form 4 filings). */
function insiderAnswer(six: any, rate: number, L: (en: string, id: string) => string): string {
  const b = six.buy_value ?? 0, sl = six.sale_value ?? 0
  if (!b && !sl) return L('No insider bought or sold shares on the market in the last 6 months.', 'Tidak ada orang dalam yang membeli atau menjual saham di pasar dalam 6 bulan terakhir.')
  const pp = six.planned_sale_pct as number | null
  const planned = pp == null || sl <= 0 ? ''
    : pp >= 50 ? L(` ${Math.round(pp)}% of the sales were planned in advance (10b5-1), which is routine.`, ` ${Math.round(pp)}% penjualan sudah dijadwalkan sebelumnya (10b5-1), yang tergolong rutin.`)
      : pp > 0 ? L(` Only ${Math.round(pp)}% of the sales were planned in advance (10b5-1).`, ` Hanya ${Math.round(pp)}% penjualan yang dijadwalkan sebelumnya (10b5-1).`)
        : L(' None of the sales were planned in advance (10b5-1).', ' Tidak ada penjualan yang dijadwalkan sebelumnya (10b5-1).')
  if (b > sl) return L(`Insiders bought more than they sold in the last 6 months: ${money(b, rate)} bought, ${money(sl, rate)} sold. Buys are rarer, so they stand out.`,
    `Orang dalam lebih banyak membeli daripada menjual dalam 6 bulan terakhir: beli ${money(b, rate)}, jual ${money(sl, rate)}. Pembelian lebih jarang, jadi menonjol.`) + planned
  return (b > 0 ? L(`Insiders sold ${money(sl, rate)} and bought ${money(b, rate)} on the market in the last 6 months.`,
    `Orang dalam menjual ${money(sl, rate)} dan membeli ${money(b, rate)} di pasar dalam 6 bulan terakhir.`)
    : L(`Insiders sold ${money(sl, rate)} on the market in the last 6 months and bought none.`,
      `Orang dalam menjual ${money(sl, rate)} di pasar dalam 6 bulan terakhir dan tidak membeli.`)) + planned
}
