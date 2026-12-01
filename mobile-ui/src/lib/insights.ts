// Beginner insights that work for every US stock (Nov 2026 audit, "universal with a fallback").
// Pure functions: each returns null when the data isn't there, so a card can show a plain "not enough data" line.
import { useData, ep, type Lang } from './data'

const T = (lang: Lang, en: string, id: string) => (lang === 'id' ? id : en)
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
export const monthYear = (iso: string, lang: Lang) => {
  const [y, m] = iso.split('-').map(Number)
  return `${(lang === 'id' ? MONTHS_ID : MONTHS_EN)[m - 1]} ${y}`
}
const monthsBetween = (a: string, b: string) => {
  const [ya, ma, da] = a.split('-').map(Number), [yb, mb, db] = b.split('-').map(Number)
  return Math.max(0, Math.round((yb - ya) * 12 + (mb - ma) + (db - da) / 30))
}

/* ---------- Company type: decides which cards and words apply ---------- */
export type CompanyKind = {
  /** banks, insurers and similar: debt ratios, bankruptcy score and free cash flow don't mean the usual thing */
  financial: boolean
  /** property trusts: they must pay out most of their income, so payouts over 100% of profit are normal */
  reit: boolean
  /** losing money over the last year: no P/E, profit cards become "not profitable yet" */
  loss: boolean
  /** listed less than 3 years ago: shorter history, "since listing" wording */
  newListing: boolean
  yearsListed: number | null
}

export function companyKind(profile: any, summary: any): CompanyKind {
  const ind = String(profile?.industry?.value ?? profile?.industry ?? '')
  const sector = String(profile?.sector?.value ?? profile?.sector ?? '')
  const ipo = (profile?.ipo_date?.value ?? profile?.ipo_date ?? null) as string | null
  const years = ipo ? (Date.now() - new Date(ipo).getTime()) / (365.25 * 864e5) : null
  const nm = summary?.key_stats?.net_margin?.value as number | null | undefined
  const reit = /REIT/i.test(ind)
  return {
    financial: !!(profile?.is_financial_company?.value ?? profile?.is_financial_company) || (/Financial/i.test(sector) && /Bank|Insurance|Capital Markets|Credit/i.test(ind)),
    reit,
    loss: nm != null && nm < 0,
    newListing: years != null && years < 3,
    yearsListed: years,
  }
}

/** Company type for the current ticker (profile + summary are loaded by most tabs anyway). */
export function useCompanyKind(): CompanyKind | null {
  const prof = useData<any>(ep.profile)
  const sum = useData<any>(ep.summary)
  if (!prof.data && !sum.data) return null
  return companyKind(prof.data, sum.data)
}

/* ---------- Price vs profit (P/E) as "years to earn it back" ---------- */
export function peSentence(pe: number | null | undefined, ticker: string, lang: Lang): string {
  if (pe == null || pe <= 0) return T(lang,
    `${ticker} is not making a yearly profit right now, so price vs profit can't be used. Compare the price with its sales instead (price vs sales).`,
    `${ticker} sedang tidak mencetak laba tahunan, jadi harga vs laba tidak bisa dipakai. Bandingkan harga dengan penjualannya (harga vs penjualan).`)
  const n = Math.round(pe)
  const base = T(lang, `For ${ticker}, you pay $${n} for every $1 it earns in a year.`, `Untuk ${ticker}, Anda membayar $${n} untuk setiap $1 laba setahunnya.`)
  if (pe > 100) return base + T(lang, ' That is very high: investors expect profit to grow a lot.', ' Ini sangat tinggi: investor berharap labanya tumbuh pesat.')
  return base + T(lang, ` If profit never grew, it would take about ${n} years of profit to earn back the price.`,
    ` Jika laba tidak pernah tumbuh, butuh sekitar ${n} tahun laba untuk menutup harga itu.`)
}

/* ---------- Worst drop and recovery (from daily closes) ---------- */
export type Drop = { pct: number; peakDate: string; troughDate: string; recoveredDate: string | null; monthsToRecover: number | null; belowPeakNow: number }

export function worstDrop(bars: { date: string; Close: number | null }[]): Drop | null {
  const b = bars.filter((x) => x.Close != null && x.Close > 0) as { date: string; Close: number }[]
  if (b.length < 60) return null
  let peakI = 0, bestDd = 0, bestPeak = 0, bestTrough = 0
  for (let i = 1; i < b.length; i++) {
    if (b[i].Close > b[peakI].Close) peakI = i
    const dd = b[i].Close / b[peakI].Close - 1
    if (dd < bestDd) { bestDd = dd; bestPeak = peakI; bestTrough = i }
  }
  if (bestDd > -0.05) return null
  const peak = b[bestPeak].Close
  let rec: string | null = null
  for (let i = bestTrough + 1; i < b.length; i++) if (b[i].Close >= peak) { rec = b[i].date; break }
  return {
    pct: bestDd, peakDate: b[bestPeak].date, troughDate: b[bestTrough].date, recoveredDate: rec,
    monthsToRecover: rec ? monthsBetween(b[bestTrough].date, rec) : null,
    belowPeakNow: b[b.length - 1].Close / peak - 1,
  }
}

export function dropSentence(d: Drop, lang: Lang, years: number): string {
  const span = years >= 4.5 ? T(lang, 'in the last 5 years', 'dalam 5 tahun terakhir') : T(lang, 'since it listed', 'sejak melantai')
  const fall = T(lang, `Its biggest fall ${span}: ${Math.round(Math.abs(d.pct) * 100)}% (${monthYear(d.peakDate, lang)} to ${monthYear(d.troughDate, lang)}).`,
    `Penurunan terbesarnya ${span}: ${Math.round(Math.abs(d.pct) * 100)}% (${monthYear(d.peakDate, lang)} sampai ${monthYear(d.troughDate, lang)}).`)
  if (d.recoveredDate) {
    const m = d.monthsToRecover ?? 0
    return fall + ' ' + T(lang, `It took ${m <= 1 ? 'about a month' : `${m} months`} to get back to its old high.`, `Butuh ${m <= 1 ? 'sekitar sebulan' : `${m} bulan`} untuk kembali ke puncak lamanya.`)
  }
  return fall + ' ' + T(lang, `It has not recovered yet: still ${Math.round(Math.abs(d.belowPeakNow) * 100)}% below that high.`,
    `Belum pulih: masih ${Math.round(Math.abs(d.belowPeakNow) * 100)}% di bawah puncak itu.`)
}

/* ---------- Return in rupiah vs in dollars ---------- */
export type FxRow = { date: string; rate: number }
export type RpReturn = { years: number; usd: number; idr: number; fxFrom: number; fxTo: number; from: string }

/** Stock return over `years` in USD and in IDR (price × USD/IDR rate at both ends). */
export function rupiahReturn(bars: { date: string; Close: number | null }[], fx: FxRow[], years: number): RpReturn | null {
  const b = bars.filter((x) => x.Close != null && x.Close > 0) as { date: string; Close: number }[]
  if (b.length < 2 || fx.length < 2) return null
  const last = b[b.length - 1]
  const start = new Date(last.date); start.setFullYear(start.getFullYear() - years)
  const iso = start.toISOString().slice(0, 10)
  const first = b.find((x) => x.date >= iso)
  if (!first || first.date > addDays(iso, 10)) return null   // not enough history
  const rateAt = (d: string) => {
    let r: FxRow | null = null
    for (const x of fx) { if (x.date <= d) r = x; else break }
    return r ?? (fx[0].date <= addDays(d, 10) ? fx[0] : null)
  }
  const r0 = rateAt(first.date), r1 = rateAt(last.date)
  if (!r0 || !r1) return null
  const usd = last.Close / first.Close - 1
  return { years, usd, idr: (last.Close * r1.rate) / (first.Close * r0.rate) - 1, fxFrom: r0.rate, fxTo: r1.rate, from: first.date }
}
const addDays = (iso: string, n: number) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

export function rupiahSentence(r: RpReturn, ticker: string, lang: Lang): string {
  const pc = (x: number) => `${x >= 0 ? '+' : '−'}${Math.round(Math.abs(x) * 100)}%`
  const period = r.years === 1 ? T(lang, 'the last year', 'setahun terakhir') : T(lang, `the last ${r.years} years`, `${r.years} tahun terakhir`)
  const fxMove = r.fxTo / r.fxFrom - 1
  const why = Math.abs(fxMove) < 0.01
    ? T(lang, 'The rupiah barely moved against the dollar, so both are about the same.', 'Rupiah hampir tidak bergerak terhadap dolar, jadi keduanya hampir sama.')
    : fxMove > 0
      ? T(lang, `The dollar got ${Math.round(fxMove * 100)}% stronger against the rupiah, which added to your return.`, `Dolar menguat ${Math.round(fxMove * 100)}% terhadap rupiah, sehingga menambah hasil Anda.`)
      : T(lang, `The rupiah got ${Math.round(Math.abs(fxMove) * 100)}% stronger against the dollar, which reduced your return.`, `Rupiah menguat ${Math.round(Math.abs(fxMove) * 100)}% terhadap dolar, sehingga mengurangi hasil Anda.`)
  return T(lang, `Over ${period}, ${ticker} moved ${pc(r.usd)} in dollars, and ${pc(r.idr)} in rupiah for an Indonesian investor. `,
    `Selama ${period}, ${ticker} bergerak ${pc(r.usd)} dalam dolar, dan ${pc(r.idr)} dalam rupiah bagi investor Indonesia. `) + why
}

export function useFxHistory(): FxRow[] {
  const q = useData<any>(() => ep.fxHistory())
  return ((q.env as any)?.items ?? []) as FxRow[]
}

/* ---------- Growth streak (yearly sales) ---------- */
export type Streak = { grew: number; of: number; lastUp: boolean }
export function growthStreak(values: (number | null)[]): Streak | null {
  const v = values.filter((x): x is number => x != null)
  if (v.length < 2) return null
  let grew = 0
  for (let i = 1; i < v.length; i++) if (v[i] > v[i - 1]) grew++
  return { grew, of: v.length - 1, lastUp: v[v.length - 1] > v[v.length - 2] }
}
export function streakSentence(s: Streak, what: 'sales' | 'profit', lang: Lang): string {
  const w = what === 'sales' ? T(lang, 'Sales', 'Penjualan') : T(lang, 'Profit', 'Laba')
  if (s.grew === s.of) return T(lang, `${w} grew every year for the last ${s.of} years.`, `${w} naik setiap tahun selama ${s.of} tahun terakhir.`)
  if (s.grew === 0) return T(lang, `${w} fell every year for the last ${s.of} years.`, `${w} turun setiap tahun selama ${s.of} tahun terakhir.`)
  return T(lang, `${w} grew in ${s.grew} of the last ${s.of} years${s.lastUp ? ', including the latest year' : ', but not in the latest year'}.`,
    `${w} naik di ${s.grew} dari ${s.of} tahun terakhir${s.lastUp ? ', termasuk tahun terakhir' : ', tapi tidak di tahun terakhir'}.`)
}

/* ---------- Dividend safety in words ---------- */
export function dividendSafety(payout: number | null | undefined, k: CompanyKind | null, lang: Lang): { label: string; tone: 'good' | 'neutral' | 'watch' | 'na'; sentence: string } | null {
  if (k?.reit) return { label: T(lang, 'Property trust', 'Dana properti (REIT)'), tone: 'neutral',
    sentence: T(lang, 'This is a property trust (REIT). By law it pays out most of its income, so paying more than its accounting profit is normal.',
      'Ini dana properti (REIT). Aturannya wajib membagikan sebagian besar pendapatan, jadi membayar lebih dari laba akuntansinya itu normal.') }
  if (k?.loss) return { label: T(lang, 'Not covered by profit', 'Tidak ditopang laba'), tone: 'watch',
    sentence: T(lang, 'The company is losing money, so the dividend is paid from cash or debt, not from profit. It may be cut.', 'Perusahaan sedang rugi, jadi dividen dibayar dari kas atau utang, bukan dari laba. Dividen bisa dipotong.') }
  if (payout == null || payout <= 0) return null
  const p = Math.round(payout * 100)
  if (payout <= 0.6) return { label: T(lang, 'Plenty of room', 'Masih longgar'), tone: 'good',
    sentence: T(lang, `Pays out ${p}% of its profit, so there is plenty of room to keep paying.`, `Membagikan ${p}% labanya, jadi masih banyak ruang untuk terus membayar.`) }
  if (payout <= 0.9) return { label: T(lang, 'Most of its profit', 'Sebagian besar laba'), tone: 'neutral',
    sentence: T(lang, `Pays out ${p}% of its profit. That is a lot, so there is less room if profit falls.`, `Membagikan ${p}% labanya. Cukup besar, jadi ruangnya sempit jika laba turun.`) }
  return { label: T(lang, 'More than it earns', 'Lebih dari labanya'), tone: 'watch',
    sentence: T(lang, `Pays out ${p}% of its profit, more than it earns. This can't last unless profit rises.`, `Membagikan ${p}% labanya, lebih dari yang dihasilkan. Ini tidak bisa bertahan kecuali laba naik.`) }
}

/* ---------- How long the cash lasts (for companies burning cash) ---------- */
export function cashRunwayYears(cash: number | null, yearlyFcf: number | null): number | null {
  if (cash == null || yearlyFcf == null || yearlyFcf >= 0 || cash <= 0) return null
  return cash / -yearlyFcf
}

