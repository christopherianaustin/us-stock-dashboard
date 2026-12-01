// "Learn the words": every term in plain language, from the same glossary files as the ⓘ sheets (EN / ID).
import { useState } from 'react'
import { useSettings } from '../lib/data'
import { glossary, useL, useT } from '../lib/i18n'

/** Grouped by the section where the word appears, in the order a beginner meets them. */
const GROUPS: { title: [string, string]; keys: string[] }[] = [
  { title: ['Overview', 'Ringkasan'], keys: ['market_cap', 'pe', 'growth', 'margins', 'debt_to_equity', 'dividend_yield', 'analyst_ratings'] },
  { title: ['Financials', 'Keuangan'], keys: ['revenue', 'net_income', 'eps_surprise', 'fcf', 'cagr', 'roe'] },
  { title: ['Stock price', 'Harga saham'], keys: ['valuation_history', 'peers', 'target_upside', 'dcf', 'graham', 'ps', 'pb', 'ev_ebitda'] },
  { title: ['Risks', 'Risiko'], keys: ['net_debt', 'piotroski', 'altman', 'volatility', 'max_drawdown', 'beta'] },
  { title: ['Holders', 'Pemegang saham'], keys: ['holders', 'holders_13f', 'institutional_ownership', 'insider_net', 'cluster_buying', 'big_owners', 'short_interest'] },
  { title: ['Comparison', 'Perbandingan'], keys: ['price_chart', 'relative_performance', 'support_resistance', 'sma', 'rsi', 'macd'] },
]

export function GlossaryPage({ onClose }: { onClose: () => void }) {
  const t = useT()
  const L = useL()
  const { lang } = useSettings()
  const [q, setQ] = useState('')
  const match = (k: string) => {
    const g = glossary(lang, k)
    return g && (!q || `${g.label} ${g.what}`.toLowerCase().includes(q.toLowerCase())) ? g : null
  }
  return (
    <div className="fixed inset-0 z-30 bg-white flex flex-col" role="dialog" aria-label={t('learn')}>
      <div className="flex items-center gap-3 px-6 h-[58px] shrink-0">
        <button type="button" onClick={onClose} aria-label={L('Back', 'Kembali')} className="size-6 grid place-items-center bg-transparent border-0 p-0 cursor-pointer relative after:absolute after:-inset-2.5">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M20 12H5M11 5l-7 7 7 7" stroke="#082F57" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <span className="t-link text-navy">{t('learn')}</span>
      </div>
      <div className="px-6 shrink-0">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Search a word', 'Cari istilah')}
          className="w-full h-10 rounded-full border border-grey2 px-4 t-label-m text-navy outline-none focus:border-purple" />
      </div>
      <div className="flex-1 overflow-auto px-6 pb-8">
        {GROUPS.map((gr) => {
          const items = gr.keys.map((k) => [k, match(k)] as const).filter(([, g]) => g)
          if (!items.length) return null
          return (
            <section key={gr.title[0]} className="mt-5">
              <h3 className="t-label text-purple m-0">{lang === 'id' ? gr.title[1] : gr.title[0]}</h3>
              <dl className="m-0 mt-2 flex flex-col gap-3">
                {items.map(([k, g]) => (
                  <div key={k}>
                    <dt className="t-label text-navy">{g!.label}</dt>
                    <dd className="t-label-m text-dgrey m-0 mt-0.5">{g!.what}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )
        })}
      </div>
    </div>
  )
}
