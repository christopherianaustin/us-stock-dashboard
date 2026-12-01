// Plain-language labels for key numbers (same rules as core/plain_language.py, worded for Rupiah).
// Tones describe the data only: good / neutral / watch / na. Never a buy / sell verdict.
import type { Lang } from './data'

export type Tone = 'good' | 'neutral' | 'watch' | 'na'
export type Explained = { label: string; tone: Tone; sentence: string }

const T = (lang: Lang, en: string, id: string) => (lang === 'id' ? id : en)
const p0 = (v: number) => `${Math.round(Math.abs(v) * 100)}%`
const NA = (lang: Lang): Explained => ({ label: T(lang, 'Not available', 'Tidak tersedia'), tone: 'na', sentence: '' })

export function peRatio(pe: number | null, pctile: number | null, lang: Lang): Explained {
  if (pe == null) return NA(lang)
  const s = T(lang, `Investors pay Rp ${pe.toFixed(2)} for every Rp 1 of yearly profit.`,
    `Investor membayar Rp ${pe.toFixed(2)} untuk setiap Rp 1 laba tahunan.`)
  if (pctile == null) return { label: T(lang, 'No history to compare', 'Belum ada riwayat'), tone: 'neutral', sentence: s }
  if (pctile >= 0.8) return { label: T(lang, 'Pricier than usual', 'Lebih mahal dari biasanya'), tone: 'watch',
    sentence: s + T(lang, ` That is higher than on ${p0(pctile)} of days in the past 5 years.`, ` Lebih tinggi dari ${p0(pctile)} hari dalam 5 tahun terakhir.`) }
  if (pctile <= 0.2) return { label: T(lang, 'Cheaper than usual', 'Lebih murah dari biasanya'), tone: 'good',
    sentence: s + T(lang, ` That is lower than on ${p0(1 - pctile)} of days in the past 5 years.`, ` Lebih rendah dari ${p0(1 - pctile)} hari dalam 5 tahun terakhir.`) }
  return { label: T(lang, 'Around its usual level', 'Sekitar level biasanya'), tone: 'neutral', sentence: s }
}

export function multiple(v: number | null, peer: number | null, lang: Lang, what: string): Explained {
  if (v == null) return NA(lang)
  const s = T(lang, `The market values the company at ${v.toFixed(1)}× its ${what}.`, `Pasar menilai perusahaan ${v.toFixed(1)}× ${what}-nya.`)
  if (peer == null || peer <= 0) return { label: T(lang, 'No peers to compare', 'Tanpa pembanding'), tone: 'neutral', sentence: s }
  const r = v / peer
  if (r >= 1.3) return { label: T(lang, 'Pricier than peers', 'Lebih mahal dari sejenis'), tone: 'watch', sentence: s }
  if (r <= 0.77) return { label: T(lang, 'Cheaper than peers', 'Lebih murah dari sejenis'), tone: 'good', sentence: s }
  return { label: T(lang, 'Close to peers', 'Mirip sejenis'), tone: 'neutral', sentence: s }
}

export function revenueGrowth(g: number | null, lang: Lang): Explained {
  if (g == null) return NA(lang)
  const s = T(lang, `Sales were ${p0(g)} ${g >= 0 ? 'higher' : 'lower'} than the same quarter last year.`,
    `Penjualan ${p0(g)} ${g >= 0 ? 'lebih tinggi' : 'lebih rendah'} dibanding kuartal yang sama tahun lalu.`)
  if (g >= 0.1) return { label: T(lang, 'Growing fast', 'Tumbuh cepat'), tone: 'good', sentence: s }
  if (g >= 0.02) return { label: T(lang, 'Growing', 'Tumbuh'), tone: 'good', sentence: s }
  if (g > -0.02) return { label: T(lang, 'About flat', 'Relatif datar'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'Shrinking', 'Menyusut'), tone: 'watch', sentence: s }
}

export function netMargin(m: number | null, lang: Lang): Explained {
  if (m == null) return NA(lang)
  if (m < 0) return { label: T(lang, 'Losing money', 'Merugi'), tone: 'watch',
    sentence: T(lang, `Loses Rp ${Math.abs(m).toFixed(2)} on every Rp 1 of sales.`, `Rugi Rp ${Math.abs(m).toFixed(2)} dari setiap Rp 1 penjualan.`) }
  const s = T(lang, `Keeps Rp ${m.toFixed(2)} as profit from every Rp 1 of sales.`, `Menyisakan Rp ${m.toFixed(2)} laba dari setiap Rp 1 penjualan.`)
  if (m >= 0.2) return { label: T(lang, 'Very profitable', 'Sangat menguntungkan'), tone: 'good', sentence: s }
  if (m >= 0.05) return { label: T(lang, 'Profitable', 'Menguntungkan'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'Thin profit', 'Laba tipis'), tone: 'watch', sentence: s }
}

export function roe(v: number | null, lang: Lang): Explained {
  if (v == null) return NA(lang)
  const s = T(lang, `Earns Rp ${v.toFixed(2)} of profit a year for every Rp 1 the owners have in the company.`,
    `Menghasilkan laba Rp ${v.toFixed(2)} per tahun untuk setiap Rp 1 modal pemilik.`)
  if (v >= 0.15) return { label: T(lang, 'High return', 'Imbal hasil tinggi'), tone: 'good', sentence: s }
  if (v >= 0.08) return { label: T(lang, 'Fair return', 'Imbal hasil wajar'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'Low return', 'Imbal hasil rendah'), tone: 'watch', sentence: s }
}

export function debtToEquity(de: number | null, lang: Lang, isFinancial: boolean): Explained {
  if (isFinancial) return { label: T(lang, 'Not meaningful for banks', 'Tidak bermakna untuk bank'), tone: 'na',
    sentence: T(lang, "Borrowing and lending is a bank's core business, so this ratio doesn't apply.", 'Meminjam dan meminjamkan adalah bisnis inti bank, jadi rasio ini tidak berlaku.') }
  if (de == null) return NA(lang)
  const s = T(lang, `Has Rp ${de.toFixed(2)} of debt for every Rp 1 the owners have in the company.`, `Memiliki utang Rp ${de.toFixed(2)} untuk setiap Rp 1 modal pemilik.`)
  if (de <= 0.5) return { label: T(lang, 'Low debt', 'Utang rendah'), tone: 'good', sentence: s }
  if (de <= 1.5) return { label: T(lang, 'Moderate debt', 'Utang sedang'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'High debt', 'Utang tinggi'), tone: 'watch', sentence: s }
}

export function dividendYield(y: number | null, pays: boolean, lang: Lang): Explained {
  if (!pays) return { label: T(lang, 'No dividend', 'Tanpa dividen'), tone: 'neutral',
    sentence: T(lang, "Doesn't pay a dividend. Profits are reinvested or used for buybacks.", 'Tidak membagi dividen. Laba diinvestasikan kembali atau dipakai untuk buyback.') }
  if (y == null) return NA(lang)
  const s = T(lang, `Pays about Rp ${num2(y * 100)} a year for every Rp 100 invested.`, `Membayar sekitar Rp ${num2(y * 100)} per tahun untuk setiap Rp 100 yang diinvestasikan.`)
  if (y >= 0.04) return { label: T(lang, 'High yield', 'Imbal hasil tinggi'), tone: 'good', sentence: s }
  if (y >= 0.015) return { label: T(lang, 'Moderate yield', 'Imbal hasil sedang'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'Small yield', 'Imbal hasil kecil'), tone: 'neutral', sentence: s }
}
const num2 = (v: number) => v.toFixed(2)

export function beta(b: number | null, lang: Lang): Explained {
  if (b == null) return NA(lang)
  const s = T(lang, `When the market moved 1%, this stock tended to move about ${b.toFixed(1)}%.`, `Saat pasar bergerak 1%, saham ini cenderung bergerak sekitar ${b.toFixed(1)}%.`)
  if (b <= 0.8) return { label: T(lang, 'Calmer than the market', 'Lebih tenang dari pasar'), tone: 'good', sentence: s }
  if (b <= 1.2) return { label: T(lang, 'Moves with the market', 'Bergerak seperti pasar'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'Bigger swings than the market', 'Ayunan lebih besar dari pasar'), tone: 'watch', sentence: s }
}

export function volatility(v: number | null, lang: Lang): Explained {
  if (v == null) return NA(lang)
  const s = T(lang, `In a typical year the price moves about ±${p0(v)}.`, `Dalam setahun biasa harga bergerak sekitar ±${p0(v)}.`)
  if (v <= 0.2) return { label: T(lang, 'Calm', 'Tenang'), tone: 'good', sentence: s }
  if (v <= 0.4) return { label: T(lang, 'Average swings', 'Ayunan rata-rata'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'Very jumpy', 'Sangat bergejolak'), tone: 'watch', sentence: s }
}

export function drawdown(v: number | null, lang: Lang): Explained {
  if (v == null) return NA(lang)
  const s = T(lang, `The biggest fall from a peak was ${p0(v)}.`, `Penurunan terbesar dari puncak adalah ${p0(v)}.`)
  if (v >= -0.2) return { label: T(lang, 'Small falls', 'Penurunan kecil'), tone: 'good', sentence: s }
  if (v >= -0.4) return { label: T(lang, 'Medium falls', 'Penurunan sedang'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'Deep falls', 'Penurunan dalam'), tone: 'watch', sentence: s }
}

export function sharpe(v: number | null, lang: Lang): Explained {
  if (v == null) return NA(lang)
  const s = T(lang, 'Return earned per unit of risk taken over the last year.', 'Imbal hasil per satuan risiko dalam setahun terakhir.')
  if (v >= 1) return { label: T(lang, 'Good reward for the risk', 'Imbalan baik untuk risikonya'), tone: 'good', sentence: s }
  if (v >= 0) return { label: T(lang, 'Some reward for the risk', 'Ada imbalan untuk risikonya'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'Lost money for the risk', 'Rugi untuk risikonya'), tone: 'watch', sentence: s }
}

export function simpleLevel(v: number | null, good: number, ok: number, lang: Lang, higherBetter = true): Explained {
  if (v == null) return NA(lang)
  const g = higherBetter ? v >= good : v <= good
  const o = higherBetter ? v >= ok : v <= ok
  return g ? { label: T(lang, 'Strong', 'Kuat'), tone: 'good', sentence: '' }
    : o ? { label: T(lang, 'Fair', 'Wajar'), tone: 'neutral', sentence: '' }
      : { label: T(lang, 'Weak', 'Lemah'), tone: 'watch', sentence: '' }
}

/* ---------- Beginner wording for the Overview (audit 2026-11: answer questions, not metrics) ---------- */

/** Company size from market value (US dollars): Big ≥ $10B, Medium $2B-10B, Small below $2B. */
export function companySize(capUsd: number | null, lang: Lang): Explained & { word: string } {
  if (capUsd == null) return { ...NA(lang), word: '' }
  if (capUsd >= 10e9) return { label: T(lang, 'Big company', 'Perusahaan besar'), word: T(lang, 'big', 'besar'), tone: 'neutral',
    sentence: T(lang, 'One of the larger companies in the US (worth over $10 billion). Big companies are usually steadier.', 'Salah satu perusahaan besar di AS (bernilai lebih dari $10 miliar). Perusahaan besar biasanya lebih stabil.') }
  if (capUsd >= 2e9) return { label: T(lang, 'Medium company', 'Perusahaan menengah'), word: T(lang, 'medium-sized', 'menengah'), tone: 'neutral',
    sentence: T(lang, 'A medium-sized company (worth $2 to $10 billion).', 'Perusahaan menengah (bernilai $2 sampai $10 miliar).') }
  return { label: T(lang, 'Small company', 'Perusahaan kecil'), word: T(lang, 'small', 'kecil'), tone: 'watch',
    sentence: T(lang, 'A small company (worth under $2 billion). Small companies can grow fast but their price swings more.', 'Perusahaan kecil (bernilai di bawah $2 miliar). Bisa tumbuh cepat, tapi harganya lebih bergejolak.') }
}

type Level = 'strong' | 'neutral' | 'weak' | 'not_applicable' | null | undefined
const TONE_OF: Record<string, Tone> = { strong: 'good', neutral: 'neutral', weak: 'watch' }

/** The 7 scorecard pillars as a question and a plain answer ("Price: Pricier than usual") instead of "Valuation: Weak". */
export const PILLAR_WORDS: Record<string, { q: [string, string]; a: Record<string, [string, string]> }> = {
  valuation: { q: ['Price', 'Harga'], a: { strong: ['Cheaper than usual', 'Lebih murah dari biasa'], neutral: ['About usual', 'Wajar'], weak: ['Pricier than usual', 'Lebih mahal dari biasa'] } },
  growth: { q: ['Growth', 'Pertumbuhan'], a: { strong: ['Growing fast', 'Tumbuh cepat'], neutral: ['Growing slowly', 'Tumbuh pelan'], weak: ['Slow or shrinking', 'Lambat atau menyusut'] } },
  profitability: { q: ['Profit', 'Laba'], a: { strong: ['Very profitable', 'Sangat untung'], neutral: ['Profitable', 'Untung'], weak: ['Low profit or loss', 'Laba rendah atau rugi'] } },
  financial_health: { q: ['Debt & safety', 'Utang & keamanan'], a: { strong: ['Low risk', 'Risiko rendah'], neutral: ['Some risk', 'Ada risiko'], weak: ['Higher risk', 'Risiko lebih tinggi'] } },
  earnings_quality: { q: ['Profit quality', 'Kualitas laba'], a: { strong: ['Reliable', 'Andal'], neutral: ['Mixed', 'Campuran'], weak: ['Unreliable', 'Kurang andal'] } },
  momentum: { q: ['Price trend', 'Tren harga'], a: { strong: ['Rising', 'Naik'], neutral: ['Flat', 'Datar'], weak: ['Falling', 'Turun'] } },
  dividend: { q: ['Dividend', 'Dividen'], a: { strong: ['Strong payer', 'Pembayar kuat'], neutral: ['Some payout', 'Ada dividen'], weak: ['Weak payout', 'Dividen lemah'], not_applicable: ['None', 'Tidak ada'] } },
}

export function pillarWords(pillar: string, level: Level, lang: Lang): { q: string; a: string; tone: Tone } {
  const w = PILLAR_WORDS[pillar]
  const i = lang === 'id' ? 1 : 0
  if (!w) return { q: pillar, a: level ?? 'N/A', tone: 'na' }
  const a = level ? w.a[level] : undefined
  return { q: w.q[i], a: a ? a[i] : T(lang, 'Not enough data', 'Data kurang'), tone: level ? TONE_OF[level] ?? 'na' : 'na' }
}

/** One plain sentence at the top of the page, from the rule-based pillar levels and the company size (no AI). */
export function oneLiner(levels: Record<string, Level>, capUsd: number | null, lang: Lang): string {
  const size = companySize(capUsd, lang).word
  const pick = (k: string, m: Record<string, [string, string]>) => { const v = levels[k]; return v && m[v] ? m[v][lang === 'id' ? 1 : 0] : null }
  const profit = pick('profitability', { strong: ['very profitable', 'sangat menguntungkan'], neutral: ['profitable', 'menguntungkan'], weak: ['not very profitable', 'kurang menguntungkan'] })
  const growth = pick('growth', { strong: ['growing fast', 'tumbuh cepat'], neutral: ['growing slowly', 'tumbuh pelan'], weak: ['growing slowly or shrinking', 'tumbuh lambat atau menyusut'] })
  const debt = pick('financial_health', { strong: ['low debt risk', 'risiko utang rendah'], neutral: ['some debt risk', 'ada risiko utang'], weak: ['higher debt risk', 'risiko utang lebih tinggi'] })
  const price = pick('valuation', { strong: ['lower than usual', 'lebih murah dari biasanya'], neutral: ['around its usual level', 'sekitar level biasanya'], weak: ['higher than usual', 'lebih mahal dari biasanya'] })
  const parts = [profit, growth].filter(Boolean)
  if (lang === 'id') {
    let s = `Perusahaan ${size || ''}`.trim()
    if (parts.length) s += `, ${parts.join(', ')}`
    if (debt) s += `, dengan ${debt}`
    s += '.'
    if (price) s += ` Harga sahamnya ${price}.`
    return s
  }
  let s = `A ${size ? size + ' ' : ''}company`
  if (parts.length) s += ` that is ${parts.join(' and ')}`
  if (debt) s += `, with ${debt}`
  s += '.'
  if (price) s += ` The share price is ${price}.`
  return s
}

/** Price swings in words, from 1-year volatility (beginners don't need the number first). */
export function priceSwings(vol: number | null, lang: Lang): Explained {
  if (vol == null) return NA(lang)
  const s = T(lang, `In a typical year the price moves about ±${p0(vol)}.`, `Dalam setahun biasa harga bergerak sekitar ±${p0(vol)}.`)
  if (vol <= 0.2) return { label: T(lang, 'Low', 'Rendah'), tone: 'good', sentence: s }
  if (vol <= 0.4) return { label: T(lang, 'Medium', 'Sedang'), tone: 'neutral', sentence: s }
  return { label: T(lang, 'High', 'Tinggi'), tone: 'watch', sentence: s }
}
