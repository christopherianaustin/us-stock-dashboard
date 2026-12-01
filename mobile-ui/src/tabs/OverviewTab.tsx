// Overview: "What is this company like, in one look?" (beginner audit, Nov 2026)
// One plain sentence, the 7 checks as question + answer pills, one AI card, 6 key cards (4 more under See more),
// what Wall Street analysts say (clearly not Nanovest), and the company details at the bottom.
import { useState, type ReactNode } from 'react'
import { ep, usePrefetchAI, useData, useSettings, type V } from '../lib/data'
import { dateShort, num, pct, rpS } from '../lib/format'
import { glossary, useL, useT } from '../lib/i18n'
import * as P from '../lib/plain'
import { companyKind, peSentence, type CompanyKind } from '../lib/insights'
import { AIInsight } from '../components/AIInsight'
import { AnalystCard, CompanyCard } from '../components/Cards'
import { Badge, Card, DataCard, Empty, ErrorLine, SeeMore, Skeleton, ToneChip, Updated, Val, useSheet } from '../components/ui'

type Pillar = { pillar: string; label: string; score: number | null; level: P.Tone | string | null; metrics_used: number; metrics_total: number; explanation: string }
const FEATURED = [['All Stocks', 'Top 100', 'Sports', 'Social Media'], ['Eco Friendly', 'Visionary', 'Tech Giants', 'Lifestyle']]
const chip = 't-label-m text-navy bg-white border border-grey2 rounded-full px-4 py-1 whitespace-nowrap cursor-pointer'

export type GoTab = 'money' | 'price' | 'safety' | 'owners' | 'news'

export function OverviewTab({ rate, onToast, onGo }: { rate: number; onToast: (m: string) => void; onGo: (t: GoTab) => void }) {
  usePrefetchAI(['summary'])
  const t = useT()
  const L = useL()
  const s = useSettings()
  const sum = useData<any>(ep.summary)
  const val = useData<any>(ep.valuation)
  const snt = useData<any>(ep.sentiment)
  const prof = useData<any>(ep.profile)
  const hold = useData<any>(ep.holders)
  const ern = useData<any>(ep.earnings)
  const kind = sum.data || prof.data ? companyKind(prof.data, sum.data) : null

  return (
    <>
      {/* One-line summary + the 7 checks */}
      <DataCard q={sum} title={L('Check this stock in 6 steps', 'Cek saham ini dalam 6 langkah')} h={160}
        info={{ title: t('stock_analysis'), what: L('The 6 questions to ask about any stock, answered by our rules from the data in this app. Tap a step to see the details.', '6 pertanyaan untuk saham apa pun, dijawab oleh aturan kami dari data di aplikasi ini. Ketuk langkah untuk melihat detailnya.'),
          how: (sum.data?.scorecard ?? []).map((p: Pillar) => `${P.pillarWords(p.pillar, p.level as any, s.lang).q}: ${p.explanation}`).join('\n\n'),
          good_bad: t('not_advice') }}>
        {(d) => d.scorecard?.length ? (
          <>
            <p className="t-body text-navy m-0 font-semibold">
              {P.oneLiner(Object.fromEntries(d.scorecard.map((p: Pillar) => [p.pillar, p.level])), d.header?.market_cap?.value ?? null, s.lang)}
            </p>
            <Checklist levels={Object.fromEntries(d.scorecard.map((p: Pillar) => [p.pillar, p.level]))} kind={kind}
              holders={hold.data} earnings={ern.data} onGo={onGo} />
            <p className="t-action text-dgrey mt-3 mb-0">{t('not_advice')}</p>
            <SeeMore label={L('How we checked', 'Cara kami memeriksa')}>
              <div className="flex flex-col gap-3">
                {d.scorecard.map((p: Pillar) => (
                  <div key={p.pillar} className="flex items-center justify-between gap-2">
                    <div>
                      <div className="t-label text-navy">{P.pillarWords(p.pillar, p.level as any, s.lang).q}</div>
                      <div className="t-action text-dgrey">{L(`based on ${p.metrics_used} of ${p.metrics_total} measures`, `berdasarkan ${p.metrics_used} dari ${p.metrics_total} ukuran`)}</div>
                    </div>
                    <span className="t-label text-navy">{p.score == null ? 'N/A' : `${num(p.score)}/100`}</span>
                  </div>
                ))}
              </div>
              <p className="t-action text-dgrey mt-3 mb-0">{L('70 or more = the good side, 40 to 69 = middle, under 40 = the weak side.', '70 ke atas = sisi baik, 40 sampai 69 = tengah, di bawah 40 = sisi lemah.')}</p>
            </SeeMore>
          </>
        ) : <Empty icon="doc">{L('The checks need financial statements, which are not available for this company.', 'Cek ini butuh laporan keuangan, yang tidak tersedia untuk perusahaan ini.')}</Empty>}
      </DataCard>

      {!sum.loading && sum.data && <AIInsight tab="summary" standalone />}

      {/* Key cards */}
      <section>
        <h2 className="t-link text-navy m-0">{t('key_stats')}</h2>
        {sum.loading || val.loading ? (
          <div className="flex gap-3 mt-3 overflow-hidden">{[0, 1, 2].map((i) => <Skeleton key={i} h={132} className="w-[148px] shrink-0" />)}</div>
        ) : sum.data ? (
          <KeyCards d={sum.data} rate={rate} pePct={val.data?.history_stats?.pe?.value?.percentile ?? null}
            peMedian={val.data?.history_stats?.pe?.value?.median ?? null} isFin={!!prof.data?.is_financial_company} kind={kind} ticker={s.ticker} />
        ) : <div className="mt-3 bg-white rounded-2xl shadow-card p-4"><ErrorLine onRetry={() => { sum.retry(); val.retry() }} detail={sum.error ?? val.error} kind={sum.errKind ?? val.errKind} /></div>}
      </section>

      {/* What Wall Street analysts say: a third-party opinion */}
      <DataCard q={snt} title={L('What Wall Street analysts say', 'Pendapat analis Wall Street')} info="analyst_ratings" h={260}>
        {(d) => {
          const c = d.analyst_consensus?.value?.counts
          if (!c) return <Empty icon="people">{d.analyst_consensus?.na_reason && !/^N\/A/.test(d.analyst_consensus.na_reason) ? d.analyst_consensus.na_reason : L('No Wall Street analysts cover this stock right now.', 'Belum ada analis Wall Street yang meliput saham ini.')}</Empty>
          return <AnalystCard ticker={s.ticker} tag={d.analyst_consensus.license_tag}
            counts={[c.strongBuy, c.buy, c.hold, c.sell, c.strongSell].map((x: number) => x ?? 0)} />
        }}
      </DataCard>

      {/* About the company (collapsed: most users open it once) */}
      {prof.loading ? <Skeleton h={120} /> : prof.error || !prof.data ? (
        <section className="bg-white rounded-2xl shadow-card p-4"><ErrorLine onRetry={prof.retry} detail={prof.error} kind={prof.errKind} /></section>
      ) : (() => {
        const p = prof.data
        const v = (k: string) => p[k]
        const site = p.website?.value as string | null
        const peers = (p.peers?.value ?? []) as string[]
        return (
          <Card title={L('About the company', 'Tentang perusahaan')} defaultOpen={false}>
            <CompanyCard legalName={p.name?.value ?? s.ticker} ticker={s.ticker} description={p.description?.value ?? p.description?.na_reason ?? L('No description available.', 'Deskripsi tidak tersedia.')}
              rows={[
                { label: 'CEO', value: <Val v={v('ceo')} f={(x) => String(x).replace(/^(Mr\.|Ms\.|Mrs\.|Dr\.) /, '')} /> },
                { label: L('Industry', 'Industri'), value: <Val v={v('industry')} f={String} /> },
                { label: L('Number of employees', 'Jumlah karyawan'), value: <Val v={v('employees')} f={(x) => num(x)} /> },
                { label: L('Headquarters', 'Kantor pusat'), value: <Val v={v('headquarters')} f={String} /> },
                { label: 'Website', value: site ? <a href={site} target="_blank" rel="noreferrer noopener" className="text-purple no-underline">{site.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a> : <Val v={v('website')} f={String} /> },
              ]} bare />
            {peers.length > 0 && (
              <>
                <div className="t-label text-navy mt-4">{t('similar')}</div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {peers.map((x) => <button key={x} type="button" className={chip} onClick={() => { s.setTicker(x); document.querySelector('.phone-scroll')?.scrollTo({ top: 0 }) }}>{x}</button>)}
                </div>
              </>
            )}
            <Updated when={prof.env?.generated_at} />
          </Card>
        )
      })()}

      <section>
        <h2 className="t-link text-navy m-0">{t('featured')}</h2>
        <div className="overflow-x-auto no-scrollbar mt-4 -mx-6">
          <div className="flex flex-col gap-4 px-6 w-max">
            {FEATURED.map((row, r) => (
              <div key={r} className="flex gap-2">{row.map((c) => <button key={c} type="button" className={chip} onClick={() => onToast(L('Prototype only', 'Hanya prototipe'))}>{c}</button>)}</div>
            ))}
          </div>
        </div>
      </section>
    </>
  )
}

/* ---------- 6 key cards (and 4 more under See more); tap one for the plain explanation ---------- */
type KC = { key: string; label: string; value: ReactNode; e: P.Explained; g: string; v?: V }

function KeyCards({ d, rate, pePct, peMedian, isFin, kind, ticker }: { d: any; rate: number; pePct: number | null; peMedian: number | null; isFin: boolean; kind: CompanyKind | null; ticker: string }) {
  const { lang } = useSettings()
  const L = useL()
  const t = useT()
  const open = useSheet()
  const [more, setMore] = useState(false)
  const ks = d.key_stats as Record<string, V>
  const peers = d.peer_medians?.value ?? {}
  const x = (k: string) => (ks[k]?.value ?? null) as number | null
  const cap = d.header?.market_cap?.value ?? null
  const pe = x('pe'), nm = x('net_margin'), dy = x('dividend_yield'), de = x('debt_to_equity')
  const pays = !!ks.dividend_yield
  const size = P.companySize(cap, lang)
  const peE = P.peRatio(pe, pePct, lang)
  const main: KC[] = [
    { key: 'pe', g: 'pe', label: L('Price vs profit', 'Harga vs laba'), v: ks.pe,
      value: pe == null ? (kind?.loss ? L('No profit yet', 'Belum laba') : null) : `${num(pe, 1)}x`,
      e: pe == null && kind?.loss ? { label: L('Use price vs sales', 'Pakai harga vs penjualan'), tone: 'na', sentence: peSentence(null, ticker, lang) }
        : { ...peE, sentence: pe == null ? '' : peSentence(pe, ticker, lang)
          + (peMedian ? L(` Its usual level in the last 5 years: ${num(peMedian, 0)}x.`, ` Level biasanya dalam 5 tahun terakhir: ${num(peMedian, 0)}x.`) : '') } },
    { key: 'revenue_yoy', g: 'growth', label: L('Sales growth', 'Pertumbuhan penjualan'), v: ks.revenue_yoy,
      value: x('revenue_yoy') == null ? null : `${x('revenue_yoy')! >= 0 ? '+' : '−'}${pct(Math.abs(x('revenue_yoy')!), 0)}`, e: P.revenueGrowth(x('revenue_yoy'), lang) },
    { key: 'net_margin', g: 'margins', label: L('Profit per Rp 100 of sales', 'Laba dari tiap Rp 100 penjualan'), v: ks.net_margin,
      value: nm == null ? null : `${nm < 0 ? '−' : ''}Rp ${num(Math.abs(nm * 100), 0)}`, e: P.netMargin(nm, lang) },
    { key: 'size', g: 'market_cap', label: L('Company size', 'Ukuran perusahaan'), v: d.header?.market_cap,
      value: cap == null ? null : size.word.charAt(0).toUpperCase() + size.word.slice(1),
      e: { ...size, label: cap == null ? size.label : rpS(cap, rate) } },
    { key: 'debt_to_equity', g: 'debt_to_equity', label: L('Debt level', 'Tingkat utang'), v: ks.debt_to_equity,
      value: isFin ? '—' : de == null ? null : de <= 0.5 ? L('Low', 'Rendah') : de <= 1.5 ? L('Medium', 'Sedang') : L('High', 'Tinggi'),
      e: P.debtToEquity(de, lang, isFin && de == null) },
    { key: 'dividend_yield', g: 'dividend_yield', label: L('Yearly cash payout', 'Dividen per tahun'), v: ks.dividend_yield,
      value: !pays ? L('None', 'Tidak ada') : dy == null ? null : `Rp ${num(dy * 1e6, 0)}`,
      e: pays && dy != null ? { ...P.dividendYield(dy, true, lang), sentence: L(`About Rp ${num(dy * 1e6, 0)} a year for every Rp 1 juta invested (${pct(dy)}).`, `Sekitar Rp ${num(dy * 1e6, 0)} per tahun untuk setiap Rp 1 juta yang diinvestasikan (${pct(dy)}).`) } : P.dividendYield(dy, pays, lang) },
  ]
  const extra: KC[] = [
    { key: 'ps', g: 'ps', label: L('Price vs sales (P/S)', 'Harga vs penjualan (P/S)'), v: ks.ps, value: x('ps') == null ? null : `${num(x('ps')!, 1)}x`,
      e: P.multiple(x('ps'), peers.ps ?? null, lang, lang === 'id' ? 'penjualan' : 'sales') },
    { key: 'ev_ebitda', g: 'ev_ebitda', label: 'EV/EBITDA', v: ks.ev_ebitda, value: x('ev_ebitda') == null ? null : `${num(x('ev_ebitda')!, 1)}x`,
      e: P.multiple(x('ev_ebitda'), peers.ev_ebitda ?? null, lang, lang === 'id' ? 'laba operasi (EBITDA)' : 'operating earnings (EBITDA)') },
    { key: 'roe', g: 'roe', label: L("Profit on owners' money (ROE)", 'Laba dari modal pemilik (ROE)'), v: ks.roe, value: x('roe') == null ? null : pct(x('roe')!, 0), e: P.roe(x('roe'), lang) },
    { key: 'beta', g: 'beta', label: L('Moves vs the market (beta)', 'Gerak vs pasar (beta)'), v: ks.beta, value: x('beta') == null ? null : num(x('beta')!, 2), e: P.beta(x('beta'), lang) },
  ]
  const cards = more ? [...main, ...extra] : main
  return (
    <>
      <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-6 px-6 pt-3 pb-4 snap-x snap-mandatory scroll-px-6">
        {cards.map((c) => {
          const gl = glossary(lang, c.g)
          return (
            <button key={c.key} type="button" onClick={() => open({ title: c.label, what: gl?.what, how: gl?.how, good_bad: gl?.good_bad,
              extra: c.e.sentence ? <p className="t-body text-navy m-0 bg-lavender rounded-xl p-3">{c.e.sentence}</p> : undefined })}
              aria-label={`${c.label}: ${c.value ?? 'N/A'}. ${c.e.label}`}
              className="snap-start shrink-0 w-[148px] min-h-[132px] bg-white rounded-2xl shadow-card p-3 text-left border-0 cursor-pointer flex flex-col">
              <span className="t-label-m text-dgrey">{c.label}</span>
              <span className="t-subtitle text-navy mt-1">{c.value ?? 'N/A'}</span>
              {c.value == null && c.v?.na_reason && <span className="t-action text-grey">{c.v.na_reason}</span>}
              <span className="mt-auto pt-2"><ToneChip tone={c.e.tone}>{c.e.label}</ToneChip></span>
              <Badge tag={c.v?.license_tag} />
            </button>
          )
        })}
      </div>
      <button type="button" onClick={() => setMore(!more)} className="p-0 bg-transparent border-0 t-action-b text-purple cursor-pointer">
        {more ? t('see_less') : L('See 4 more measures', 'Lihat 4 ukuran lainnya')} {more ? '▴' : '▾'}
      </button>
    </>
  )
}

/* ---------- "Check this stock in 6 steps": the same 6 questions for every stock, each opens its section ---------- */
type Step = { q: string; a: string; tone: P.Tone; why?: string; go: GoTab }

function Checklist({ levels, kind, holders, earnings, onGo }: {
  levels: Record<string, any>; kind: CompanyKind | null; holders: any; earnings: any; onGo: (t: GoTab) => void
}) {
  const L = useL()
  const { lang } = useSettings()
  const w = (k: string) => P.pillarWords(k, levels[k], lang)
  const profit = w('profitability'), growth = w('growth'), price = w('valuation'), risk = w('financial_health')

  // Insiders, last 6 months of open-market trades
  const six = holders?.insider_summary?.value?.['6m']
  let ins: Step = { q: L('Are insiders buying or selling?', 'Orang dalam membeli atau menjual?'), a: L('Not enough data', 'Data kurang'), tone: 'na', go: 'owners' }
  if (six) {
    if (six.buy_value > 0 && six.buy_value >= six.sale_value) ins = { ...ins, a: L('Insiders bought', 'Orang dalam membeli'), tone: 'good', why: L('Buys are rarer than sales, so they stand out.', 'Pembelian lebih jarang dari penjualan, jadi menonjol.') }
    else if (six.sale_value > 0) ins = { ...ins, a: L('Insiders sold', 'Orang dalam menjual'), tone: 'neutral',
      why: six.planned_sale_pct != null && six.planned_sale_pct >= 50 ? L(`${Math.round(six.planned_sale_pct)}% of it was planned in advance (routine).`, `${Math.round(six.planned_sale_pct)}% sudah direncanakan sebelumnya (rutin).`)
        : L('Insiders often sell for taxes or personal reasons.', 'Orang dalam sering menjual untuk pajak atau alasan pribadi.') }
    else ins = { ...ins, a: L('No trades', 'Tidak ada transaksi'), tone: 'neutral', why: L('No open-market buys or sales in 6 months.', 'Tidak ada beli atau jual di pasar dalam 6 bulan.') }
  }

  // Latest results vs what analysts expected (last 4 months)
  const last = ((earnings?.history?.items ?? []) as any[]).filter((h) => h.eps_reported != null).slice(-1)[0]
  const recent = last && Date.now() - new Date(last.date).getTime() < 120 * 864e5
  const res: Step = !recent ? { q: L('How were the latest results?', 'Bagaimana hasil terakhirnya?'), a: L('No recent report', 'Belum ada laporan baru'), tone: 'na', go: 'money' }
    : { q: L('How were the latest results?', 'Bagaimana hasil terakhirnya?'), go: 'money',
      a: last.result === 'beat' ? L('Beat expectations', 'Di atas perkiraan') : last.result === 'miss' ? L('Missed expectations', 'Di bawah perkiraan') : L('Met expectations', 'Sesuai perkiraan'),
      tone: last.result === 'beat' ? 'good' : last.result === 'miss' ? 'watch' : 'neutral', why: L(`Reported ${dateShort(last.date)}.`, `Dilaporkan ${dateShort(last.date)}.`) }

  const steps: Step[] = [
    { q: L('Does it make money?', 'Apakah menghasilkan laba?'), go: 'money', ...(kind?.loss
      ? { a: L('Not yet, losing money', 'Belum, masih rugi'), tone: 'watch' as const } : { a: profit.a, tone: profit.tone }) },
    { q: L('Is it growing?', 'Apakah bertumbuh?'), a: growth.a, tone: growth.tone, go: 'money' },
    { q: L('Is the price high?', 'Apakah harganya mahal?'), a: price.a, tone: price.tone, go: 'price',
      why: kind?.loss ? L('Compared using price vs sales, since there is no profit.', 'Dibandingkan dengan harga vs penjualan, karena belum ada laba.') : undefined },
    { q: L('Is it risky?', 'Apakah berisiko?'), a: risk.a, tone: risk.tone, go: 'safety',
      why: kind?.financial ? L('Banks are checked differently: debt is part of their business.', 'Bank diperiksa berbeda: utang adalah bagian dari bisnisnya.') : undefined },
    ins,
    res,
  ]
  return (
    <ol className="list-none m-0 p-0 mt-4 flex flex-col divide-y divide-lgrey">
      {steps.map((x, i) => (
        <li key={i}>
          <button type="button" onClick={() => onGo(x.go)} className="w-full flex items-center gap-3 py-2.5 bg-transparent border-0 p-0 text-left cursor-pointer">
            <span className="size-6 rounded-full bg-lavender text-purple t-action-b grid place-items-center shrink-0">{i + 1}</span>
            <span className="flex-1 min-w-0">
              <span className="t-label-m text-navy block">{x.q}</span>
              <span className="mt-1 inline-block"><ToneChip tone={x.tone}>{x.a}</ToneChip></span>
              {x.why && <span className="t-action text-dgrey block mt-0.5">{x.why}</span>}
            </span>
            <span className="text-purple font-bold" aria-hidden>›</span>
          </button>
        </li>
      ))}
    </ol>
  )
}
