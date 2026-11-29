import { ep, usePrefetchAI, useData, useSettings } from '../lib/data'
import { dateShort, num, pct } from '../lib/format'
import { useL, useT } from '../lib/i18n'
import { AIInsight } from '../components/AIInsight'
import { CompanyCard } from '../components/Cards'
import { DataCard, Empty, ErrorLine, NA, Row, Skeleton, Val } from '../components/ui'

const FEATURED = [['All Stocks', 'Top 100', 'Sports', 'Social Media'], ['Eco Friendly', 'Visionary', 'Tech Giants', 'Lifestyle']]
const chip = 't-label-m text-navy bg-white border border-grey2 rounded-full px-4 py-1 whitespace-nowrap cursor-pointer'

export function AboutTab({ rate, onToast }: { rate: number; onToast: (m: string) => void }) {
  usePrefetchAI(['company_profile', 'ownership_sentiment'])   // AI Insight starts with the data, not after it
  const t = useT()
  const L = useL()
  const s = useSettings()
  const prof = useData<any>(ep.profile)
  const own = useData<any>(ep.sentiment)

  return (
    <>
      {!prof.loading && prof.data && <AIInsight tab="company_profile" standalone />}
      {prof.loading ? <Skeleton h={300} /> : prof.error || !prof.data ? (
        <section className="bg-white rounded-2xl shadow-card p-4"><ErrorLine onRetry={prof.retry} detail={prof.error} kind={prof.errKind} /></section>
      ) : (() => {
        const p = prof.data
        const v = (k: string) => p[k]
        const site = p.website?.value as string | null
        return (
          <CompanyCard legalName={p.name?.value ?? s.ticker} ticker={s.ticker} description={p.description?.value ?? p.description?.na_reason ?? L('No description available.', 'Deskripsi tidak tersedia.')}
            rows={[
              { label: 'CEO', value: <Val v={v('ceo')} f={(x) => String(x).replace(/^(Mr\.|Ms\.|Mrs\.|Dr\.) /, '')} /> },
              { label: L('Industry', 'Industri'), value: <Val v={v('industry')} f={String} /> },
              { label: L('Sector', 'Sektor'), value: <Val v={v('sector')} f={String} /> },
              { label: L('Number of employees', 'Jumlah karyawan'), value: <Val v={v('employees')} f={(x) => num(x)} /> },
              { label: L('Headquarters', 'Kantor pusat'), value: <Val v={v('headquarters')} f={String} /> },
              { label: 'Website', value: site ? <a href={site} target="_blank" rel="noreferrer noopener" className="text-purple no-underline">{site.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a> : <Val v={v('website')} f={String} /> },
              { label: L('Exchange', 'Bursa'), value: <Val v={v('exchange')} f={String} /> },
              { label: L('Fiscal year end', 'Akhir tahun fiskal'), value: <Val v={v('fiscal_year_end')} f={(x) => String(x).replace(/ \(.*\)$/, '')} /> },
              { label: L('IPO date', 'Tanggal IPO'), value: <Val v={v('ipo_date')} f={(x) => dateShort(x)} /> },
            ]} />
        )
      })()}

      <DataCard q={own} title={t('ownership')} info="short_interest" h={120} ai="ownership_sentiment">
        {(d) => <Ownership d={d} rate={rate} />}
      </DataCard>

      <DataCard q={prof} title={t('similar')} info="peers">
        {(p) => {
          const peers = (p.peers?.value ?? []) as string[]
          return !peers.length ? <Empty icon="people">{L('No similar companies listed for this stock.', 'Tidak ada perusahaan sejenis untuk saham ini.')}</Empty> : (
            <>
              <div className="flex flex-wrap gap-2">
                {peers.map((x) => <button key={x} type="button" className={chip} onClick={() => { s.setTicker(x); scrollTo({ top: 0 }); document.querySelector('.phone-scroll')?.scrollTo({ top: 0 }) }}>{x}</button>)}
              </div>
              <p className="t-action text-dgrey mt-3 mb-0">{L('Tap one to open that stock.', 'Ketuk untuk membuka saham itu.')}</p>
            </>
          )
        }}
      </DataCard>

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

function Ownership({ d }: { d: any; rate: number }) {
  const L = useL()
  const sh = d.short_interest?.value
  return sh ? (
    <div className="flex flex-col gap-3">
      <Row label={L('Shares sold short', 'Saham yang di-short')} value={sh.pct_float != null ? L(`${pct(sh.pct_float, 1)} of float`, `${pct(sh.pct_float, 1)} dari float`) : '—'} />
      <Row label={L('Days to cover', 'Hari untuk menutup')} value={sh.days_to_cover != null ? num(sh.days_to_cover, 1) : '—'} />
      <p className="t-action text-dgrey m-0">{L('Who owns the stock and insider trades are in the Holders section.', 'Pemilik saham dan transaksi orang dalam ada di bagian Pemegang Saham.')}</p>
    </div>
  ) : <NA reason={d.short_interest?.na_reason} />
}
