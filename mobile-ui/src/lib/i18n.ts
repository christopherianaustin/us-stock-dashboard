// Interface text in English and Bahasa Indonesia. Explanations come from the shared glossary files
// (config/glossary_*.yaml, exported by scripts/make_mobile_mocks.py).
import gEn from '../i18n/glossary_en.json'
import gId from '../i18n/glossary_id.json'
import { useSettings, type Lang } from './data'

const S = {
  // the 7 sections, each answering one beginner question
  overview: ['Overview', 'Ringkasan'], money: ['Financials', 'Keuangan'], price: ['Stock price', 'Harga saham'],
  safety: ['Risks', 'Risiko'], owners: ['Holders', 'Pemegang saham'], charts: ['Comparison', 'Perbandingan'],
  see_more: ['See more', 'Lihat lebih banyak'], see_less: ['See less', 'Lebih sedikit'],
  updated: ['Updated', 'Diperbarui'], learn: ['Learn the words', 'Pelajari istilahnya'],
  good_signs: ['Good signs', 'Kabar baik'], watch_outs: ['Watch-outs', 'Perlu diwaspadai'],
  analysis: ['Analysis', 'Analisis'], fundamentals: ['Fundamentals', 'Fundamental'], news: ['News', 'Berita'],
  financials: ['Financials', 'Keuangan'], technicals: ['Technicals', 'Teknikal'], holders: ['Holders', 'Pemegang Saham'], about: ['About', 'Tentang'],
  stock_analysis: ['Stock analysis', 'Analisis saham'], looks_good: ['What looks good', 'Yang terlihat baik'],
  to_watch: ['What to watch', 'Yang perlu diperhatikan'], not_advice: ['Our read of the data, not advice.', 'Bacaan kami atas data, bukan saran.'],
  key_stats: ['Key stats', 'Statistik utama'], analyst_ratings: ['Analyst ratings', 'Rating analis'],
  price_target: ['Price Target Forecast', 'Perkiraan Target Harga'], how_scored: ['How we scored this', 'Cara kami menilai'],
  valuation: ['Valuation', 'Valuasi'], fair_value: ['Fair value estimate', 'Estimasi nilai wajar'],
  profitability: ['Profitability', 'Profitabilitas'], growth: ['Growth', 'Pertumbuhan'],
  health: ['Financial health', 'Kesehatan keuangan'], dividends: ['Dividends', 'Dividen'],
  latest_news: ['Latest news', 'Berita terbaru'], sec_filings: ['SEC filings', 'Laporan SEC'],
  quarterly: ['Quarterly', 'Kuartalan'], annual: ['Annual', 'Tahunan'],
  rev_profit: ['Revenue & profit', 'Pendapatan & laba'], margins: ['Margins', 'Margin'],
  cash_flow: ['Cash flow', 'Arus kas'], cash_debt: ['Cash vs debt', 'Kas vs utang'], earnings: ['Earnings', 'Laba per saham'],
  full_statement: ['See full statement', 'Lihat laporan lengkap'],
  price_chart: ['Price chart', 'Grafik harga'], sr: ['Support & resistance', 'Support & resistance'],
  momentum: ['Momentum', 'Momentum'], perf: ['Performance vs S&P 500', 'Kinerja vs S&P 500'], risk: ['Risk', 'Risiko'],
  company: ['Company details', 'Detail perusahaan'], ownership: ['Short interest', 'Short interest'],
  similar: ['Similar companies', 'Perusahaan sejenis'], featured: ['Featured in', 'Ditampilkan di'],
  disclaimer: ['This information is for educational purposes only and is not investment advice. Past performance does not guarantee future results. Data may be delayed or inaccurate.',
    'Informasi ini hanya untuk edukasi dan bukan saran investasi. Kinerja masa lalu tidak menjamin hasil di masa depan. Data bisa tertunda atau tidak akurat.'],
  retry: ["Couldn't load this section. Tap to retry.", 'Bagian ini gagal dimuat. Ketuk untuk mencoba lagi.'],
  wall_street: ["Wall Street analysts' ratings, not Nanovest's view", 'Rating analis Wall Street, bukan pandangan Nanovest'],
  estimate: ['Estimate based on assumptions. Not a prediction.', 'Estimasi berdasarkan asumsi. Bukan prediksi.'],
  sr_note: ['Areas where price reacted before. Not guarantees.', 'Area di mana harga pernah bereaksi. Bukan jaminan.'],
  next_earnings: ['Earnings', 'Laporan laba'], in_days: ['in {n} days', '{n} hari lagi'],
} satisfies Record<string, [string, string]>

export type TKey = keyof typeof S
export const tr = (lang: Lang, k: TKey, vars: Record<string, string | number> = {}) =>
  S[k][lang === 'id' ? 1 : 0].replace(/\{(\w+)\}/g, (_, v) => String(vars[v] ?? ''))

/** Inline pair for one-off text: L('Share price', 'Harga saham'). */
export function useL() {
  const { lang } = useSettings()
  return (en: string, id: string) => (lang === 'id' ? id : en)
}

export function useT() {
  const { lang } = useSettings()
  return (k: TKey, vars?: Record<string, string | number>) => tr(lang, k, vars)
}

export type GlossaryEntry = { label?: string; what?: string; how?: string; good_bad?: string }
const G: Record<Lang, Record<string, any>> = { en: gEn as any, id: gId as any }
export const glossary = (lang: Lang, key: string): GlossaryEntry | undefined => G[lang][key] ?? G.en[key]
export const glossaryUi = (lang: Lang) => G[lang]._ui as { what: string; how: string; good_bad: string }
