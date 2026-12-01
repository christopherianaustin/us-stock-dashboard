// Data layer: settings (ticker, language, data mode, safe mode, badges) and one hook to load any API section.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { API, DEFAULT_MODE, MOCK_BASE, MOCK_TICKERS } from '../config'
import { setDateLang } from './format'

/* ---------- API shapes (see api/main.py) ---------- */
export type V<T = any> = {
  value: T | null; source?: string | null; license_tag?: string | null; as_of?: string | null
  derived?: boolean; na_reason?: string | null; note?: string | null; label?: string; unit?: string; group?: string
}
export type Block<T = any> = {
  available: boolean; source: string; license_tag: string; as_of?: string; na_reason?: string; items: T[]; note?: string
}
export type Env<T = any> = {
  ticker: string; generated_at: string; production_safe_mode: boolean; disclaimer: string; warnings: string[]; data: T
}

export const SAFE_TEXT = 'Requires licensed data provider'

/* ---------- settings ---------- */
export type Mode = 'auto' | 'live' | 'mock'
export type Lang = 'en' | 'id'
type Settings = {
  ticker: string; setTicker: (t: string) => void
  lang: Lang; setLang: (l: Lang) => void
  mode: Mode; setMode: (m: Mode) => void
  safe: boolean; setSafe: (b: boolean) => void
  badges: boolean; setBadges: (b: boolean) => void
}
const Ctx = createContext<Settings | null>(null)

function startTicker() {
  return (new URLSearchParams(location.search).get('t') ?? 'AAPL').toUpperCase().replace('.', '-')
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const q = new URLSearchParams(location.search)
  const [ticker, setTickerState] = useState(startTicker)
  const [lang, setLang] = useState<Lang>(q.get('lang') === 'id' ? 'id' : 'en')
  const [mode, setMode] = useState<Mode>((q.get('mode') as Mode) || DEFAULT_MODE)
  const [safe, setSafe] = useState(q.get('safe') === '1')
  const [badges, setBadges] = useState(q.get('badges') === '1')
  setDateLang(lang)
  const setTicker = (t: string) => {
    const s = t.trim().toUpperCase().replace('.', '-')
    if (!s) return
    setTickerState(s)
    const u = new URL(location.href); u.searchParams.set('t', s); history.replaceState(null, '', u)
  }
  return (
    <Ctx.Provider value={{ ticker, setTicker, lang, setLang, mode, setMode, safe, setSafe, badges, setBadges }}>
      {children}
    </Ctx.Provider>
  )
}
export const useSettings = () => useContext(Ctx)!

/* ---------- endpoints ---------- */
export type Ep = { key: string; mock: string; live: string }
export const ep = {
  summary: (t: string, lang: Lang): Ep => ({ key: `summary_${lang}`, mock: lang === 'id' ? 'summary_id' : 'summary', live: `${API.summary(t)}?lang=${lang}` }),
  ratios: (t: string): Ep => ({ key: 'ratios', mock: 'ratios', live: API.ratios(t) }),
  valuation: (t: string): Ep => ({ key: 'valuation', mock: 'valuation', live: API.valuation(t) }),
  technicals: (t: string): Ep => ({ key: 'technicals', mock: 'technicals', live: `${API.technicals(t)}?range=5y` }),
  earnings: (t: string): Ep => ({ key: 'earnings', mock: 'earnings', live: API.earnings(t) }),
  dividends: (t: string): Ep => ({ key: 'dividends', mock: 'dividends', live: API.dividends(t) }),
  ownership: (t: string): Ep => ({ key: 'ownership', mock: 'ownership', live: API.ownership(t) }),
  sentiment: (t: string): Ep => ({ key: 'sentiment', mock: 'sentiment', live: API.sentiment(t) }),
  holders: (t: string): Ep => ({ key: 'holders', mock: 'holders', live: API.holders(t) }),
  news: (t: string): Ep => ({ key: 'news', mock: 'news', live: `${API.news(t)}?days=30` }),
  profile: (t: string): Ep => ({ key: 'profile', mock: 'profile', live: API.profile(t) }),
  financials: (t: string, period: 'quarterly' | 'annual', st: 'income' | 'balance' | 'cashflow'): Ep => ({
    key: `financials_${period}_${st}`, mock: `financials_${period}_${st}`,
    live: `${API.financials(t)}?period=${period}&statement=${st}&periods=${period === 'quarterly' ? 12 : 6}`,
  }),
  fx: (): Ep => ({ key: 'fx', mock: 'fx', live: API.fx() }),
  /** USD/IDR weekly closes (5 years), for "your return in rupiah". Same for every ticker. */
  fxHistory: (): Ep => ({ key: 'fx_history', mock: 'fx_history', live: API.fxHistory() }),
  /** AI Insight for one section. Money in Rupiah in both languages, like the rest of the app. */
  ai: (t: string, lang: Lang, tab: AiTab): Ep => ({
    key: `ai_${tab}_${lang}`, mock: `ai_${tab}_${lang}`, live: `${API.ai(t)}?tab=${tab}&lang=${lang}&currency=IDR`,
  }),
}

export type AiTab = 'summary' | 'price_technicals' | 'earnings' | 'financials' | 'valuation' | 'profitability_health'
  | 'dividends' | 'ownership_sentiment' | 'holders' | 'news_filings' | 'company_profile'

class HttpError extends Error {
  status: number
  constructor(status: number, msg: string) { super(msg); this.status = status }
}

/** Why a section could not load. The screen picks friendly words for each kind (see errorText). */
export type ErrKind = 'api_down' | 'not_found' | 'no_saved' | 'server'
export class AppError extends Error {
  kind: ErrKind
  constructor(kind: ErrKind, detail: string) { super(detail); this.kind = kind }
}

/** Friendly EN / ID words for a load error. */
export function errorText(kind: ErrKind | undefined, lang: Lang, t: string): { title: string; body: string } {
  const id = lang === 'id'
  switch (kind) {
    case 'api_down': return id
      ? { title: 'Tidak bisa terhubung ke data', body: `API demo tidak berjalan, dan belum ada data tersimpan untuk ${t}. Jalankan API (lihat README) atau pilih saham dengan data tersimpan.` }
      : { title: "Can't reach the data service", body: `The demo API isn't running, and there is no saved data for ${t}. Start the API (see README) or pick a stock with saved data.` }
    case 'not_found': return id
      ? { title: `${t} tidak ditemukan`, body: 'Periksa kode sahamnya. Prototipe ini hanya mendukung saham AS.' }
      : { title: `We couldn't find ${t}`, body: 'Check the ticker. This prototype covers US stocks only.' }
    case 'no_saved': return id
      ? { title: `Belum ada data tersimpan untuk ${t}`, body: 'Mode data tersimpan aktif. Jalankan API untuk memuat saham ini, atau pilih saham lain.' }
      : { title: `No saved data for ${t}`, body: 'Saved-data mode is on. Start the API to load this stock, or pick another one.' }
    default: return id
      ? { title: 'Layanan data sedang bermasalah', body: 'Coba lagi sebentar lagi.' }
      : { title: 'The data service had a problem', body: 'Please try again in a moment.' }
  }
}

async function getJson(url: string) {
  const r = await fetch(url)
  if (!r.ok) {
    let detail = r.statusText
    try { detail = (await r.json()).detail ?? detail } catch { /* not JSON */ }
    throw new HttpError(r.status, String(detail))
  }
  return r.json()
}

/** In safe mode, hide every DEMO_ONLY value of saved data, the same way the API does. */
function redact(o: any): any {
  if (Array.isArray(o)) return o.map(redact)
  if (o && typeof o === 'object') {
    if (o.license_tag === 'DEMO_ONLY') {
      if ('items' in o) return { ...o, available: false, items: [], na_reason: SAFE_TEXT }
      if ('value' in o) return { ...o, value: null, na_reason: SAFE_TEXT }
    }
    const r: any = {}
    for (const k of Object.keys(o)) r[k] = redact(o[k])
    return r
  }
  return o
}

export type Src = 'live' | 'mock'
async function load(t: string, e: Ep, mode: Mode, safe: boolean): Promise<{ env: any; src: Src }> {
  const isFx = e.key.startsWith('fx')   // shared by every ticker: one saved file at the mock root
  const hasMock = isFx || (MOCK_TICKERS as readonly string[]).includes(t)
  if (mode !== 'mock') {
    try {
      const env = await getJson(`${e.live}${e.live.includes('?') ? '&' : '?'}safe_mode=${safe}`)
      return { env, src: 'live' }
    } catch (err) {
      const unreachable = !(err instanceof HttpError)
      const status = err instanceof HttpError ? err.status : 0
      // a real "not available" answer (e.g. unknown ticker, no dividends) is not a reason to switch to saved data
      if (!unreachable && status < 500) throw new AppError(status === 404 ? 'not_found' : 'server', (err as Error).message)
      if (mode === 'live' || !hasMock) throw new AppError(unreachable ? 'api_down' : 'server', String((err as Error).message ?? err))
    }
  }
  if (!hasMock) throw new AppError('no_saved', `No saved data for ${t}`)
  const env = await getJson(isFx ? `${MOCK_BASE}/${e.mock}.json` : `${MOCK_BASE}/${t}/${e.mock}.json`)
  if (env.error) throw new AppError(env.status === 404 ? 'not_found' : 'server', env.error)
  const out = safe ? redact(env) : env
  if (!isFx && safe) out.production_safe_mode = true
  return { env: out, src: 'mock' }
}

const cache = new Map<string, Promise<{ env: any; src: Src }>>()

/* ---------- Browser copy of the first screen (name, price, chart, rate) ----------
   On a repeat visit the page shows the last live answer at once, then swaps in the fresh one
   when it arrives. Only these sections are kept, for up to 12 hours, in this browser only. */
const PERSIST = /^(summary_|technicals$|fx$)/
const MAX_AGE_MS = 12 * 3600e3
const storeKey = (key: string) => `nv:${key}`
function readStored(key: string): any | null {
  try {
    const x = JSON.parse(localStorage.getItem(storeKey(key)) ?? 'null')
    return x && Date.now() - x.at < MAX_AGE_MS ? x.env : null
  } catch { return null }
}
function writeStored(key: string, env: any) {
  const v = JSON.stringify({ at: Date.now(), env })
  try { localStorage.setItem(storeKey(key), v) } catch {
    // storage full: forget the older copies and try once more
    try {
      Object.keys(localStorage).filter((k) => k.startsWith('nv:')).forEach((k) => localStorage.removeItem(k))
      localStorage.setItem(storeKey(key), v)
    } catch { /* private window or storage blocked: just skip */ }
  }
}

function start(key: string, t: string, e: Ep, mode: Mode, safe: boolean) {
  const p = load(t, e, mode, safe)
  cache.set(key, p)
  p.then((r) => { if (r.src === 'live' && PERSIST.test(e.key)) writeStored(key, r.env) }, () => cache.delete(key))
  return p
}

export type Q<T> = { loading: boolean; error?: string; errKind?: ErrKind; data?: T; env?: Env<T>; src?: Src; retry: () => void }

/** Start loading sections in the background (used to warm up the other tabs after the first screen). */
export function prefetch(t: string, eps: Ep[], mode: Mode, safe: boolean) {
  for (const e of eps) {
    const key = `${mode}|${safe}|${e.key.startsWith('fx') ? '' : t}|${e.key}`
    if (!cache.has(key)) start(key, t, e, mode, safe)
  }
}

/** Start the AI Insight requests of a tab as soon as the tab opens, at the same time as its data, instead of
 *  waiting for each section's data to load first. Only pass sections that are open by default: collapsed
 *  sections still wait until they are opened, so nothing extra is generated. */
export function usePrefetchAI(tabs: AiTab[]) {
  const s = useSettings()
  const list = tabs.join(',')
  useEffect(() => {
    prefetch(s.ticker, list.split(',').map((x) => ep.ai(s.ticker, s.lang, x as AiTab)), s.mode, s.safe)
  }, [s.ticker, s.lang, s.mode, s.safe, list])
}

/** Load one API section for the current ticker (cached per ticker / mode / safe mode). */
export function useData<T = any>(make: (t: string, lang: Lang) => Ep): Q<T> {
  const s = useSettings()
  const e = make(s.ticker, s.lang)
  const key = `${s.mode}|${s.safe}|${e.key.startsWith('fx') ? '' : s.ticker}|${e.key}`
  const [nonce, setNonce] = useState(0)
  const [st, setSt] = useState<{ key: string; loading: boolean; error?: string; errKind?: ErrKind; env?: any; src?: Src }>({ key, loading: true })
  useEffect(() => {
    let alive = true
    const p = cache.get(key) ?? start(key, s.ticker, e, s.mode, s.safe)
    // show the browser copy straight away (if any) while the fresh answer loads
    const stored = s.mode !== 'mock' && PERSIST.test(e.key) ? readStored(key) : null
    setSt(stored ? { key, loading: false, env: stored, src: 'live' } : { key, loading: true })
    p.then((r) => alive && setSt({ key, loading: false, env: r.env, src: r.src }))
      .catch((err) => {
        if (!alive || stored) return // keep showing the browser copy rather than an error
        setSt({ key, loading: false, error: String(err?.message ?? err), errKind: err instanceof AppError ? err.kind : 'server' })
      })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, nonce])
  const cur = st.key === key ? st : { loading: true }
  return {
    loading: cur.loading, error: (cur as any).error, errKind: (cur as any).errKind, env: (cur as any).env, data: (cur as any).env?.data,
    src: (cur as any).src, retry: () => { cache.delete(key); setNonce((n) => n + 1) },
  }
}

/** USD → IDR rate: live from the API, else the saved rate, else the fixed mock rate. */
export function useRate(fallback: number) {
  const q = useData<any>(() => ep.fx())
  const env = q.env as any
  const live = env?.value ?? null
  return {
    rate: (live as number | null) ?? fallback,
    asOf: env?.as_of as string | undefined,
    kind: live == null ? 'mock' : q.src === 'live' ? 'live' : 'saved',
  } as { rate: number; asOf?: string; kind: 'live' | 'saved' | 'mock' }
}
