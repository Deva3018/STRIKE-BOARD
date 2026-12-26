import type { Candle, SymbolName } from "../db";

/**
 * Deterministic synthetic 5-minute intraday candles (09:15–15:25 IST)
 * used only when the user explicitly clicks "Load sample demo data"
 * while external historical CSV packs are unavailable.
 */
export function generateSampleCandles(symbol: SymbolName): Candle[] {
  const datasetId = `${symbol}-sample-demo`;
  const startPrice = symbol === "NIFTY 50" ? 24250 : 79800;
  const stepScale = symbol === "NIFTY 50" ? 18 : 60;
  const candles: Candle[] = [];

  // 10 weekdays in Jan 2026
  const tradingDays = [
    "2026-01-05",
    "2026-01-06",
    "2026-01-07",
    "2026-01-08",
    "2026-01-09",
    "2026-01-12",
    "2026-01-13",
    "2026-01-14",
    "2026-01-15",
    "2026-01-16",
  ];

  let price = startPrice;
  let seed = symbol === "NIFTY 50" ? 42 : 99;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (const day of tradingDays) {
    const dayStart = Math.floor(Date.parse(`${day}T09:15:00+05:30`) / 1000);
    // 75 five-minute bars per day (09:15 to 15:25 IST)
    for (let slot = 0; slot < 75; slot++) {
      const time = dayStart + slot * 300;
      const open = price;
      const drift = (rand() - 0.485) * stepScale;
      const close = Math.max(100, Number((open + drift).toFixed(2)));
      const wickUp = rand() * stepScale * 0.65;
      const wickDown = rand() * stepScale * 0.65;
      const high = Number((Math.max(open, close) + wickUp).toFixed(2));
      const low = Number((Math.min(open, close) - wickDown).toFixed(2));
      const volume = Math.floor(8000 + rand() * 25000);

      candles.push({
        datasetId,
        symbol,
        time,
        open,
        high,
        low,
        close,
        volume,
      });
      price = close;
    }
  }

  return candles;
}
