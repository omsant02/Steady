// Stock quotes from Yahoo's public chart endpoint, used for dashboard values and as market
// context for the agent (price, day move, 52-week range). Fetched rarely: cached for
// STOCK_QUOTE_TTL_MIN minutes (default 30), with a hardcoded fallback if Yahoo is unreachable.
import { getShockPct } from "./priceShock.js";

const TTL_MS = Number(process.env.STOCK_QUOTE_TTL_MIN ?? 30) * 60_000;
const TIMEOUT_MS = 6_000;

// Used only when Yahoo fails and nothing is cached. Roughly the pool's starting price.
const FALLBACK_PRICES: Record<string, number> = {
  TSLA: 250,
  AMZN: 230,
  AMD: 160,
  NFLX: 1000,
  PLTR: 150,
};

export type StockQuote = {
  symbol: string;
  price: number;
  changePct: number | null; // today's move
  high52w: number | null;
  low52w: number | null;
  rangePct: number | null; // where the price sits in the 52-week range, 0 = low, 100 = high
  at: string;
  fallback?: boolean;
};

const cache = new Map<string, { at: number; quote: StockQuote }>();

async function fetchQuote(symbol: string): Promise<StockQuote> {
  const res = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`,
    {
      headers: { "user-agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  if (!res.ok) throw new Error(`Yahoo HTTP ${res.status} for ${symbol}`);
  const json = (await res.json()) as any;
  const meta = json?.chart?.result?.[0]?.meta;
  const price = Number(meta?.regularMarketPrice);
  if (!Number.isFinite(price) || price <= 0) throw new Error(`no price for ${symbol}`);

  const num = (v: unknown) => (Number.isFinite(Number(v)) && v != null ? Number(v) : null);
  const high = num(meta?.fiftyTwoWeekHigh);
  const low = num(meta?.fiftyTwoWeekLow);
  const rangePct =
    high != null && low != null && high > low
      ? Math.round(((price - low) / (high - low)) * 1000) / 10
      : null;
  const change = num(meta?.regularMarketChangePercent);

  return {
    symbol,
    price,
    changePct: change != null ? Math.round(change * 100) / 100 : null,
    high52w: high,
    low52w: low,
    rangePct,
    at: new Date().toISOString(),
  };
}

function fallbackQuote(symbol: string): StockQuote | null {
  const price = FALLBACK_PRICES[symbol];
  if (!price) return null;
  return {
    symbol,
    price,
    changePct: null,
    high52w: null,
    low52w: null,
    rangePct: null,
    at: new Date().toISOString(),
    fallback: true,
  };
}

// Demo control: shift the displayed price (and the signals the agent reads) by a percent.
function applyShock(q: StockQuote, pct: number): StockQuote {
  if (!pct) return q;
  const price = Math.round(q.price * (1 + pct / 100) * 100) / 100;
  let rangePct = q.rangePct;
  if (q.high52w != null && q.low52w != null && q.high52w > q.low52w) {
    const r = ((price - q.low52w) / (q.high52w - q.low52w)) * 100;
    rangePct = Math.round(Math.min(100, Math.max(0, r)) * 10) / 10;
  }
  const changePct = Math.round(((q.changePct ?? 0) + pct) * 100) / 100;
  return { ...q, price, rangePct, changePct };
}

// One quote, cached. If Yahoo fails: the last good quote, else the hardcoded fallback.
export async function getStockQuote(symbol: string): Promise<StockQuote> {
  const key = symbol.toUpperCase();
  const shock = await getShockPct();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return applyShock(hit.quote, shock);
  try {
    const quote = await fetchQuote(key);
    cache.set(key, { at: Date.now(), quote });
    return applyShock(quote, shock);
  } catch (e) {
    if (hit) return applyShock(hit.quote, shock);
    const fb = fallbackQuote(key);
    if (fb) {
      cache.set(key, { at: Date.now() - TTL_MS + 5 * 60_000, quote: fb }); // retry Yahoo in 5 min
      return applyShock(fb, shock);
    }
    throw e;
  }
}

// Many quotes at once; a symbol that fails comes back as null.
export async function getStockQuotes(
  symbols: string[],
): Promise<Record<string, StockQuote | null>> {
  const entries = await Promise.all(
    symbols.map(async (s) => {
      try {
        return [s.toUpperCase(), await getStockQuote(s)] as const;
      } catch {
        return [s.toUpperCase(), null] as const;
      }
    }),
  );
  return Object.fromEntries(entries);
}
