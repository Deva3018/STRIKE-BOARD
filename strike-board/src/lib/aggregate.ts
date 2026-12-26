import type { UTCTimestamp } from "lightweight-charts";
import type { Candle } from "../db";

export const TIMEFRAMES = ["5m", "15m", "30m", "1h", "4h", "1D"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

export const TF_MINUTES: Record<Timeframe, number> = {
  "5m": 5,
  "15m": 15,
  "30m": 30,
  "1h": 60,
  "4h": 240,
  "1D": 1440,
};

export type Bar = {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

const IST_OFFSET_SEC = 330 * 60;
const SESSION_START_MIN = 9 * 60 + 15; // 09:15 IST

export function getISTYear(epochSec: number): number {
  return new Date((epochSec + IST_OFFSET_SEC) * 1000).getUTCFullYear();
}

export function aggregateCandles(rows: Candle[], timeframeMinutes: number): Bar[] {
  if (!rows.length) return [];

  // Deduplicate by timestamp so overlapping CSV packs never trigger chart assertions
  const deduped = new Map<number, Candle>();
  for (const r of rows) {
    deduped.set(r.time, r);
  }
  const sorted = [...deduped.values()].sort((a, b) => a.time - b.time);

  const out: Bar[] = [];
  let activeBucket = "";

  for (const r of sorted) {
    const d = new Date((r.time + IST_OFFSET_SEC) * 1000);
    const day = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
      d.getUTCDate()
    ).padStart(2, "0")}`;
    const minute = d.getUTCHours() * 60 + d.getUTCMinutes();
    const slot = timeframeMinutes >= 1440 ? 0 : Math.floor((minute - SESSION_START_MIN) / timeframeMinutes);
    const key = timeframeMinutes >= 1440 ? day : `${day}#${slot}`;

    if (key !== activeBucket) {
      activeBucket = key;
      out.push({
        time: r.time as UTCTimestamp,
        open: r.open,
        high: r.high,
        low: r.low,
        close: r.close,
        volume: r.volume,
      });
    } else {
      const last = out[out.length - 1];
      last.high = Math.max(last.high, r.high);
      last.low = Math.min(last.low, r.low);
      last.close = r.close;
      last.volume += r.volume;
    }
  }

  return out;
}

export function getBarCutoffTime(bar: Bar | undefined, tfMinutes: number): number | undefined {
  if (!bar) return undefined;
  const baseTime = Number(bar.time);
  if (tfMinutes >= 1440) {
    // End of the IST trading day
    const d = new Date((baseTime + IST_OFFSET_SEC) * 1000);
    const endOfDayUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59) / 1000 - IST_OFFSET_SEC;
    return endOfDayUtc;
  }
  return baseTime + tfMinutes * 60 - 1;
}

export function findReplayIndexForTime(bars: Bar[], replayTime: number | null): number {
  if (replayTime === null || !bars.length) return 0;
  let lo = 0;
  let hi = bars.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (Number(bars[mid].time) <= replayTime) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans + 1;
}

export function resolveDrawingX(
  targetTime: number,
  bars: Bar[],
  timeToCoord: (t: UTCTimestamp) => number | null
): number | null {
  const direct = timeToCoord(targetTime as UTCTimestamp);
  if (direct !== null) return direct;
  if (!bars.length) return null;

  // Binary search for the containing/nearest bar when viewing a higher/lower timeframe
  let lo = 0;
  let hi = bars.length - 1;
  let idx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (Number(bars[mid].time) <= targetTime) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return timeToCoord(bars[idx].time);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatISTDateTime(epochSec: number): string {
  const d = new Date((epochSec + IST_OFFSET_SEC) * 1000);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mon = MONTHS[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${dd} ${mon} ${yyyy} ${hh}:${mm} IST`;
}

export function formatISTTick(epochSec: number, tickMarkType: number): string {
  const d = new Date((epochSec + IST_OFFSET_SEC) * 1000);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mon = MONTHS[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  // 0: Year, 1: Month, 2: DayOfMonth, 3: Time, 4: TimeWithSeconds
  if (tickMarkType === 0) return String(yyyy);
  if (tickMarkType === 1) return `${mon} '${String(yyyy).slice(-2)}`;
  if (tickMarkType === 2) return `${dd} ${mon}`;
  return `${hh}:${mm}`;
}
