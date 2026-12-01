// Number rules (UI_ANALYSIS.md section 4.2): comma for thousands, dot for decimals, money in Rupiah.

const nf = (dec: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })

/** 1234567.8 → "1,234,568" (dec=0) */
export const num = (n: number, dec = 0) => nf(dec).format(n)

/** USD amount → "Rp 3,737,500" */
export const rp = (usd: number, rate: number) => `${usd < 0 ? '−' : ''}Rp ${num(Math.abs(Math.round(usd * rate)))}`

/** Big Rupiah amounts in short words. Input is already in Rp.
 *  English: "Rp 61,234 T", "Rp 5.2 B", "Rp 952 M", "Rp 100 K".
 *  Indonesian uses the usual retail words, because "M" means miliar there, not million:
 *  "Rp 61,234 T" (triliun), "Rp 5.2 M" (miliar), "Rp 952 jt" (juta), "Rp 100 rb" (ribu). */
export function rpShort(idr: number, dec = 1): string {
  const sign = idr < 0 ? '−' : ''
  const a = Math.abs(idr)
  const units: [number, string][] = dateLang === 'id'
    ? [[1e12, 'T'], [1e9, 'M'], [1e6, 'jt'], [1e3, 'rb']]
    : [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]
  for (const [v, s] of units) {
    if (a >= v) {
      const x = a / v
      return `${sign}Rp ${num(x, x >= 100 ? 0 : dec).replace(/\.0+$/, '')} ${s}`
    }
  }
  return `${sign}Rp ${num(a)}`
}
/** Short plain numbers (share counts): EN "1.16B", "959.1M", "20K"; ID "1,16 M", "959,1 jt", "20 rb" style units. */
export function shortNum(v: number, dec = 1): string {
  const a = Math.abs(v)
  const units: [number, string][] = dateLang === 'id'
    ? [[1e12, ' T'], [1e9, ' M'], [1e6, ' jt'], [1e3, ' rb']]
    : [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]
  for (const [u, s] of units) if (a >= u) return `${v < 0 ? '−' : ''}${num(a / u, a / u >= 100 ? 0 : dec)}${s}`
  return `${v < 0 ? '−' : ''}${num(a)}`
}

/** USD amount → short Rupiah */
export const rpS = (usd: number, rate: number, dec = 1) => rpShort(usd * rate, dec)

/** 1.0234 → "1.02%" (no sign; direction is shown with the arrow icon) */
export const pctAbs = (p: number) => `${num(Math.abs(p), 2)}%`

/** 12.3 → "+12.30%" */
export const pctSigned = (p: number, dec = 2) => `${p > 0 ? '+' : p < 0 ? '−' : ''}${num(Math.abs(p), dec)}%`

/** ratio 0.2761 → "27.61%" */
export const pct = (r: number, dec = 2) => `${r < 0 ? '−' : ''}${num(Math.abs(r * 100), dec)}%`

/** Format a value by its API unit. */
export function byUnit(v: number, unit: string | undefined, rate: number): string {
  switch (unit) {
    case 'x': return `${num(v, 2)}x`
    case 'ratio': return pct(v)
    case 'USD': return rpS(v, rate)
    case 'USD/shares': return rp(v, rate)
    case 'shares': return num(v)
    default: return num(v, 2)
  }
}

/** Language for dates and "3h ago" (set by SettingsProvider, so every formatter follows the language switch). */
let dateLang: 'en' | 'id' = 'en'
export const setDateLang = (l: 'en' | 'id') => { dateLang = l }

/** "2026-11-24" → "24 Nov 2026" (EN) / "24 Nov 2026" with Indonesian month names (ID: "24 Des 2026") */
export function dateShort(s?: string | null) {
  if (!s) return ''
  const d = new Date(s.length === 10 ? `${s}T00:00:00` : s)
  if (isNaN(d.getTime())) return s
  return d.toLocaleDateString(dateLang === 'id' ? 'id-ID' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '')
}

/** time since an ISO date: "3h ago" / "3 jam lalu" */
export function ago(s: string) {
  const m = Math.max(0, (Date.now() - new Date(s).getTime()) / 60000)
  const id = dateLang === 'id'
  if (m < 1) return id ? 'baru saja' : 'just now'
  if (m < 60) return id ? `${Math.floor(m)} mnt lalu` : `${Math.floor(m)}m ago`
  if (m < 1440) return id ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 60)}h ago`
  return id ? `${Math.floor(m / 1440)} hari lalu` : `${Math.floor(m / 1440)}d ago`
}

/** "Apple Inc." → "Apple" (the big name on the page) */
export function shortName(n: string) {
  // SEC names are sometimes all capitals ("BERKSHIRE HATHAWAY INC")
  if (n === n.toUpperCase()) n = n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
  return n.replace(/^The /, '')
    .replace(/,? (Inc\.?|Incorporated|Corporation|Corp\.?|Company|Co\.?|Holdings?|Ltd\.?|plc|N\.V\.|S\.A\.)$/i, '')
    .replace(/ & Co\.?$/, '').replace(/,? (Inc\.?|Corp\.?)$/i, '').trim()
}
