// Holders section (SPEC 17.5): who owns the stock and who has been buying or selling, from official SEC filings.
// Snapshot, donut, top 5 holders, insider summary, and "See all" pages for the full holders list and insider trades.
import { useState } from 'react'
import { Cell, Pie, PieChart } from 'recharts'
import { ep, usePrefetchAI, useData, useSettings } from '../lib/data'
import { dateShort, num, rpS } from '../lib/format'
import { useL, useT } from '../lib/i18n'
import { AIInsight } from '../components/AIInsight'
import { C } from '../components/charts'
import { Badge, Card, Empty, ErrorLine, NA, Pills, Row, Skeleton, ToneChip, type SheetContent } from '../components/ui'

export type HoldersPageKind = 'holders' | 'insiders'

const STATUS_ID: Record<string, string> = {
  New: 'Baru', Added: 'Menambah', Reduced: 'Mengurangi', 'Sold out': 'Terjual habis', 'No change': 'Tetap',
  'New filer': 'Pelapor baru', 'Not filed yet': 'Belum melapor', 'Partial filing': 'Laporan sebagian',
}
const tone = (s: string) => (s === 'New' || s === 'Added' ? 'good' : s === 'Reduced' || s === 'Sold out' ? 'watch' : 'neutral') as 'good' | 'watch' | 'neutral'
const shares = (v?: number | null) => v == null ? '—'
  : Math.abs(v) >= 1e9 ? `${num(v / 1e9, 2)}B` : Math.abs(v) >= 1e6 ? `${num(v / 1e6, 1)}M` : Math.abs(v) >= 1e3 ? `${num(v / 1e3, 0)}K` : num(v)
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
      <Snapshot d={d} rate={rate} />
      <WhoOwns d={d} />
      <TopHolders d={d} onSeeAll={() => onSeeAll('holders')} />
      <Insiders d={d} rate={rate} onSeeAll={() => onSeeAll('insiders')} />
      {(d.big_owners?.items ?? []).length > 0 && <BigOwners d={d} />}
    </>
  )
}

function Tile({ label, children, sub }: { label: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-lgrey p-3 min-w-0">
      <div className="t-action text-dgrey">{label}</div>
      <div className="t-link text-navy mt-1">{children}</div>
      {sub && <div className="t-action text-dgrey mt-0.5">{sub}</div>}
    </div>
  )
}

function Snapshot({ d, rate }: { d: any; rate: number }) {
  const t = useT()
  const L = useL()
  const info = useInfo()
  const s = d.snapshot ?? {}
  const f = d.data_freshness ?? {}
  const v = (x: any, fmt: (n: number) => string) => x?.value == null ? <NA reason={x?.na_reason} /> : <>{fmt(x.value)} <Badge tag={x.license_tag} /></>
  const ch = s.holders_13f_change?.value
  return (
    <Card title={t('holders')} info={info}>
      <div className="grid grid-cols-2 gap-3">
        <Tile label={L('Held by institutions', 'Dimiliki institusi')}>{v(s.institutions_pct, (n) => `${num(Math.min(n, 100), 1)}%`)}</Tile>
        <Tile label={L('Held by insiders', 'Dimiliki orang dalam')}>{v(s.insiders_pct, (n) => `${num(n, 2)}%`)}</Tile>
        <Tile label={L('13F holders', 'Pemegang 13F')} sub={ch != null ? L(`${ch > 0 ? '+' : ''}${num(ch)} vs last quarter`, `${ch > 0 ? '+' : ''}${num(ch)} vs kuartal lalu`) : undefined}>
          {v(s.holders_13f, (n) => num(n))}
        </Tile>
        <Tile label={L('Insider net, 6 months', 'Bersih orang dalam, 6 bln')}>
          {v(s.insider_net_value_6m, (n) => money(n, rate))}
        </Tile>
      </div>
      <p className="t-action text-dgrey mt-3 mb-0">
        {L('Data as of', 'Data per')} · 13F: {f.latest_13f_quarter ? dateShort(f.latest_13f_quarter) : 'N/A'}
        {f.latest_13f_quarter && f.latest_13f_quarter_complete === false ? L(' (incomplete)', ' (belum lengkap)') : ''} · Form 4: {f.latest_form4_filing ? dateShort(f.latest_form4_filing) : 'N/A'}
      </p>
    </Card>
  )
}

const OWN_ID: Record<string, string> = { Institutions: 'Institusi', Insiders: 'Orang dalam', Other: 'Lainnya', 'Insiders and other': 'Orang dalam & lainnya' }

function WhoOwns({ d }: { d: any }) {
  const L = useL()
  const b = d.ownership_breakdown
  const colors = [C.purple, C.blue, C.grey2]
  const pie = b?.value ? Object.entries(b.value as Record<string, number>).map(([name, value]) => ({ name, value: Math.max(0, value) })) : []
  return (
    <Card title={L('Who owns the stock', 'Siapa pemilik saham')} info="holders">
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
                <span className="size-2.5 rounded-sm shrink-0" style={{ background: colors[i % 3] }} />{L(x.name, OWN_ID[x.name] ?? x.name)}<b className="ml-auto pl-2">{num(x.value, 1)}%</b>
              </div>
            ))}
            <Badge tag={b.license_tag} />
          </div>
        </div>
      ) : <NA reason={b?.na_reason} />}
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
    <Card title={L('Top institutional holders', 'Pemegang institusi terbesar')} info="holders_13f">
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
  return (
    <Card title={L('Insider trades', 'Transaksi orang dalam')} info="insider_net">
      {!s ? <NA reason={sm?.na_reason} /> : (
        <>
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

function BigOwners({ d }: { d: any }) {
  const L = useL()
  return (
    <Card title={L('Owners of 5% or more', 'Pemilik 5% atau lebih')} info="big_owners">
      <div className="flex flex-col gap-3">
        {d.big_owners.items.map((o: any) => (
          <Row key={o.owner + o.filed} label={<span className="t-label-m">{o.owner}</span>} value={`${num(o.pct, 2)}%`}
            sub={`${o.type === '13D' ? L('13D: may try to influence the company', '13D: mungkin ingin memengaruhi perusahaan') : L('13G: passive investor', '13G: investor pasif')} · ${dateShort(o.filed)}${o.share_class && !/common/i.test(o.share_class) ? ` · ${o.share_class}` : ''}`} />
        ))}
      </div>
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
                      {x.kind === 'sale' && x.plan_10b5_1 ? ' · 10b5-1' : ''}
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
