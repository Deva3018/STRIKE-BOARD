import type { ITimeScaleApi, Time, UTCTimestamp } from "lightweight-charts";
import type { Bar } from "./aggregate";

export const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

export function snapToTick(price: number, tickSize: number): number {
  if (!Number.isFinite(price)) return price;
  const tick = tickSize > 0 ? tickSize : 0.05;
  const snapped = Math.round(price / tick) * tick;
  const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(tick))));
  return Number(snapped.toFixed(decimals));
}

export function estimatePxPerBar(
  bars: Bar[],
  timeScale: ITimeScaleApi<Time>
): number {
  if (bars.length >= 2) {
    const lastX = timeScale.timeToCoordinate(bars[bars.length - 1].time);
    const prevX = timeScale.timeToCoordinate(bars[bars.length - 2].time);
    if (lastX !== null && prevX !== null && lastX > prevX) {
      return lastX - prevX;
    }
  }
  return 9;
}

/**
 * Resolves a timestamp to an X pixel coordinate on the chart, supporting:
 * - exact bar timestamps
 * - cross-timeframe interpolation between bars
 * - future/past whitespace extrapolation (essential for Position tools)
 */
export function resolveTimeToX(
  targetTime: number,
  bars: Bar[],
  tfMinutes: number,
  timeScale: ITimeScaleApi<Time>
): number | null {
  const direct = timeScale.timeToCoordinate(targetTime as UTCTimestamp);
  if (direct !== null) return direct;
  if (!bars.length) return null;

  const firstTime = Number(bars[0].time);
  const lastIdx = bars.length - 1;
  const lastTime = Number(bars[lastIdx].time);
  const stepSec = Math.max(60, tfMinutes * 60);
  const pxPerBar = estimatePxPerBar(bars, timeScale);

  if (targetTime > lastTime) {
    const lastX = timeScale.timeToCoordinate(bars[lastIdx].time);
    if (lastX === null) return null;
    return lastX + ((targetTime - lastTime) / stepSec) * pxPerBar;
  }

  if (targetTime < firstTime) {
    const firstX = timeScale.timeToCoordinate(bars[0].time);
    if (firstX === null) return null;
    return firstX - ((firstTime - targetTime) / stepSec) * pxPerBar;
  }

  // Binary search surrounding bars
  let lo = 0;
  let hi = lastIdx;
  let leftIdx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (Number(bars[mid].time) <= targetTime) {
      leftIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const rightIdx = Math.min(lastIdx, leftIdx + 1);
  const lx = timeScale.timeToCoordinate(bars[leftIdx].time);
  const rx = timeScale.timeToCoordinate(bars[rightIdx].time);
  if (lx === null) return rx;
  if (rx === null || leftIdx === rightIdx) return lx;

  const lt = Number(bars[leftIdx].time);
  const rt = Number(bars[rightIdx].time);
  if (rt === lt) return lx;
  const ratio = (targetTime - lt) / (rt - lt);
  return lx + (rx - lx) * ratio;
}

/**
 * Converts an X pixel coordinate back to a timestamp, extrapolating cleanly
 * when dragged past the rightmost bar into future whitespace.
 */
export function xToTimeExtrapolated(
  x: number,
  bars: Bar[],
  tfMinutes: number,
  timeScale: ITimeScaleApi<Time>
): number | null {
  const direct = timeScale.coordinateToTime(x);
  if (direct !== null) return Number(direct);
  if (!bars.length) return null;

  const stepSec = Math.max(60, tfMinutes * 60);
  const pxPerBar = estimatePxPerBar(bars, timeScale);
  const lastIdx = bars.length - 1;
  const lastX = timeScale.timeToCoordinate(bars[lastIdx].time);
  if (lastX !== null && x >= lastX) {
    const barSteps = Math.round((x - lastX) / pxPerBar);
    return Number(bars[lastIdx].time) + barSteps * stepSec;
  }

  const firstX = timeScale.timeToCoordinate(bars[0].time);
  if (firstX !== null && x <= firstX) {
    const barSteps = Math.round((firstX - x) / pxPerBar);
    return Number(bars[0].time) - barSteps * stepSec;
  }

  return null;
}

export function extendLineEndpoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  height: number,
  bothDirections: boolean
): { sx: number; sy: number; ex: number; ey: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
    return { sx: x1, sy: y1, ex: x2, ey: y2 };
  }

  const pad = Math.max(width, height) * 2 + 200;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;

  const ex = x1 + ux * pad;
  const ey = y1 + uy * pad;
  const sx = bothDirections ? x1 - ux * pad : x1;
  const sy = bothDirections ? y1 - uy * pad : y1;

  return { sx, sy, ex, ey };
}

export type PositionMetrics = {
  riskPoints: number;
  rewardPoints: number;
  rr: number;
  riskPct: number;
  rewardPct: number;
  valid: boolean;
};

export function computePositionMetrics(
  type: "long" | "short",
  entry: number,
  stop: number,
  target: number
): PositionMetrics {
  const riskPoints = Math.abs(entry - stop);
  const rewardPoints = Math.abs(target - entry);
  const rr = riskPoints > 0 ? rewardPoints / riskPoints : 0;
  const riskPct = entry > 0 ? (riskPoints / entry) * 100 : 0;
  const rewardPct = entry > 0 ? (rewardPoints / entry) * 100 : 0;
  const valid =
    type === "long" ? stop < entry && target > entry : stop > entry && target < entry;

  return { riskPoints, rewardPoints, rr, riskPct, rewardPct, valid };
}

export type FibLevel = {
  ratio: number;
  price: number;
  label: string;
};

export function computeFibLevels(p1: number, p2: number): FibLevel[] {
  return FIB_RATIOS.map((ratio) => {
    const price = p2 + (p1 - p2) * ratio;
    return {
      ratio,
      price,
      label: `${ratio} (${price.toFixed(2)})`,
    };
  });
}

export type RangeMetrics = {
  points: number;
  pct: number;
  barsCount: number;
  durationText: string;
};

export function computeRangeMetrics(
  p1: number,
  p2: number,
  t1: number,
  t2: number,
  bars: Bar[]
): RangeMetrics {
  const points = p2 - p1;
  const pct = p1 !== 0 ? (points / p1) * 100 : 0;
  const minT = Math.min(t1, t2);
  const maxT = Math.max(t1, t2);
  const barsCount = bars.filter((b) => Number(b.time) >= minT && Number(b.time) <= maxT).length;

  const diffSec = Math.max(0, maxT - minT);
  const totalMin = Math.round(diffSec / 60);
  let durationText = `${totalMin}m`;
  if (totalMin >= 1440) {
    const days = Math.floor(totalMin / 1440);
    const remHrs = Math.floor((totalMin % 1440) / 60);
    durationText = remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
  } else if (totalMin >= 60) {
    const hrs = Math.floor(totalMin / 60);
    const remMin = totalMin % 60;
    durationText = remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
  }

  return { points, pct, barsCount, durationText };
}

export function buildDefaultPosition(
  type: "long" | "short",
  entryPrice: number,
  startTime: number,
  endTime: number,
  tfMinutes: number,
  visibleSpanPrice: number,
  tickSize: number,
  dragTargetPrice?: number
): { entry: number; stop: number; target: number; t1: number; t2: number } {
  const entry = snapToTick(entryPrice, tickSize);
  const minWidthSec = Math.max(300, tfMinutes * 60 * 12);
  const t1 = Math.min(startTime, endTime);
  const t2 = Math.max(t1 + minWidthSec, Math.max(startTime, endTime));

  const fallbackDelta = Math.max(tickSize * 10, visibleSpanPrice * 0.14);
  let targetDelta = fallbackDelta * 1.5;
  if (dragTargetPrice !== undefined) {
    const rawDiff = type === "long" ? dragTargetPrice - entry : entry - dragTargetPrice;
    if (rawDiff > tickSize * 4) {
      targetDelta = rawDiff;
    }
  }
  const stopDelta = Math.max(tickSize * 5, targetDelta * 0.5);

  if (type === "long") {
    return {
      entry,
      target: snapToTick(entry + targetDelta, tickSize),
      stop: snapToTick(Math.max(tickSize, entry - stopDelta), tickSize),
      t1,
      t2,
    };
  }
  return {
    entry,
    target: snapToTick(Math.max(tickSize, entry - targetDelta), tickSize),
    stop: snapToTick(entry + stopDelta, tickSize),
    t1,
    t2,
  };
}
