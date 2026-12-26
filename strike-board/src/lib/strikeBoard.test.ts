import { describe, expect, it } from "vitest";
import type { Candle, Trade } from "../db";
import {
  aggregateCandles,
  findReplayIndexForTime,
  formatISTDateTime,
  getBarCutoffTime,
  resolveDrawingX,
} from "./aggregate";
import {
  buildDefaultPosition,
  computeFibLevels,
  computePositionMetrics,
  computeRangeMetrics,
  extendLineEndpoints,
  snapToTick,
} from "./drawingMath";
import { parseCSVText } from "./csv";
import {
  computeJournalStats,
  computeTradePnl,
  computeUnrealizedPnl,
  tradesToCsv,
  validateBackupPayload,
  validateNewTrade,
} from "./trading";

describe("CSV parsing", () => {
  it("parses naive IST timestamps, aliases, and deduplicates overlapping times", async () => {
    const csv = [
      "datetime,o,h,l,c,vol",
      "2025-01-02 09:15:00,24000,24020,23990,24010,100",
      "2025-01-02 09:15:00,24000,24025,23990,24015,150",
      "2025-01-02 09:20:00,24015,24030,24005,24022,200",
    ].join("\n");

    const rows = await parseCSVText(csv, "test.csv", "NIFTY 50");
    expect(rows).toHaveLength(2);
    expect(rows[0].close).toBe(24015);
    expect(formatISTDateTime(rows[0].time)).toBe("02 Jan 2025 09:15 IST");
  });

  it("parses Unix seconds and milliseconds", async () => {
    const csv = [
      "epoch,open,high,low,close",
      "1735789500,100,105,99,104",
      "1735789800000,104,108,103,107",
    ].join("\n");
    const rows = await parseCSVText(csv, "unix.csv", "SENSEX");
    expect(rows.map((r) => r.time)).toEqual([1735789500, 1735789800]);
  });

  it("rejects invalid OHLC rows", async () => {
    const csv = ["datetime,open,high,low,close", "2025-01-02 09:15:00,100,95,90,94"].join("\n");
    await expect(parseCSVText(csv, "bad.csv", "NIFTY 50")).rejects.toThrow(/Invalid OHLC/);
  });
});

describe("IST aggregation & replay helpers", () => {
  const mkCandle = (isoIST: string, o: number, h: number, l: number, c: number, v = 10): Candle => ({
    datasetId: "test",
    symbol: "NIFTY 50",
    time: Math.floor(Date.parse(`${isoIST}+05:30`) / 1000),
    open: o,
    high: h,
    low: l,
    close: c,
    volume: v,
  });

  it("aligns 15m and 1h candles to 09:15 IST and deduplicates", () => {
    const candles = [
      mkCandle("2025-01-02T09:15:00", 100, 110, 95, 105, 10),
      mkCandle("2025-01-02T09:20:00", 105, 115, 100, 112, 20),
      mkCandle("2025-01-02T09:25:00", 112, 114, 108, 109, 15),
      mkCandle("2025-01-02T09:30:00", 109, 120, 107, 118, 25),
      // Duplicate timestamp with updated close
      mkCandle("2025-01-02T09:30:00", 109, 121, 107, 119, 30),
    ];

    const bars15m = aggregateCandles(candles, 15);
    expect(bars15m).toHaveLength(2);
    expect(bars15m[0]).toMatchObject({ open: 100, high: 115, low: 95, close: 109, volume: 45 });
    expect(bars15m[1]).toMatchObject({ open: 109, high: 121, low: 107, close: 119, volume: 30 });

    const bars1h = aggregateCandles(candles, 60);
    expect(bars1h).toHaveLength(1);
    expect(bars1h[0].high).toBe(121);
  });

  it("maps replay timestamp across timeframes and resolves drawing coordinates", () => {
    const candles = [
      mkCandle("2025-01-02T09:15:00", 100, 105, 99, 102),
      mkCandle("2025-01-02T09:30:00", 102, 108, 101, 107),
      mkCandle("2025-01-02T09:45:00", 107, 110, 104, 105),
    ];
    const bars15m = aggregateCandles(candles, 15);
    const tMiddle = Math.floor(Date.parse("2025-01-02T09:35:00+05:30") / 1000);

    expect(findReplayIndexForTime(bars15m, null)).toBe(0);
    expect(findReplayIndexForTime(bars15m, tMiddle)).toBe(2);

    const timeToCoord = (t: number) =>
      bars15m.some((b) => Number(b.time) === Number(t)) ? Number(t) : null;
    const x = resolveDrawingX(tMiddle, bars15m, (t) => timeToCoord(Number(t)));
    expect(x).toBe(Number(bars15m[1].time));

    const cutoff = getBarCutoffTime(bars15m[1], 15);
    expect(cutoff).toBe(Number(bars15m[1].time) + 15 * 60 - 1);
  });
});

describe("Paper trading & journal stats", () => {
  it("validates SL/TP sides for LONG and SHORT trades", () => {
    expect(
      validateNewTrade({ symbol: "NIFTY 50", side: "LONG", entry: 24000, stop: 24100, quantity: 1, brokerage: 40 })
    ).toMatch(/Stop-loss/);
    expect(
      validateNewTrade({ symbol: "NIFTY 50", side: "SHORT", entry: 24000, target: 24100, quantity: 1, brokerage: 40 })
    ).toMatch(/Target/);
    expect(
      validateNewTrade({ symbol: "NIFTY 50", side: "LONG", entry: 24000, stop: 23900, target: 24200, quantity: 50, brokerage: 40 })
    ).toBeNull();
  });

  it("computes realized/unrealized P&L, journal stats, CSV, and backup validation", () => {
    expect(computeTradePnl("LONG", 100, 120, 10, 40)).toBe(160);
    expect(computeTradePnl("SHORT", 100, 80, 10, 40)).toBe(160);

    const trades: Trade[] = [
      { id: 1, symbol: "NIFTY 50", side: "LONG", entry: 100, exit: 120, quantity: 10, brokerage: 40, status: "CLOSED", entryTime: 1000, exitTime: 2000, pnl: 160 },
      { id: 2, symbol: "NIFTY 50", side: "SHORT", entry: 100, exit: 110, quantity: 10, brokerage: 40, status: "CLOSED", entryTime: 3000, exitTime: 4000, pnl: -140 },
      { id: 3, symbol: "SENSEX", side: "LONG", entry: 200, quantity: 5, brokerage: 20, status: "OPEN", entryTime: 5000 },
    ];

    expect(computeUnrealizedPnl(trades[2], 210)).toBe(30);

    const stats = computeJournalStats(trades);
    expect(stats.totalClosed).toBe(2);
    expect(stats.wins).toBe(1);
    expect(stats.winRate).toBe(50);
    expect(stats.netPnl).toBe(20);
    expect(stats.maxDrawdown).toBe(140);
    expect(stats.profitFactor).toBeCloseTo(160 / 140);

    const csv = tradesToCsv(trades);
    expect(csv).toContain("NIFTY 50,LONG,CLOSED");
    expect(validateBackupPayload({ candles: [], drawings: [], trades: [] })).toBe(true);
    expect(validateBackupPayload({ candles: "bad" })).toBe(false);
  });
});

describe("Drawing math & TradingView tools", () => {
  it("snaps prices to instrument tick size", () => {
    expect(snapToTick(24512.37, 0.05)).toBe(24512.35);
    expect(snapToTick(24512.38, 0.05)).toBe(24512.4);
    expect(snapToTick(79812.4, 0.25)).toBe(79812.5);
  });

  it("computes Long and Short position metrics accurately", () => {
    const longM = computePositionMetrics("long", 24000, 23950, 24150);
    expect(longM.valid).toBe(true);
    expect(longM.riskPoints).toBe(50);
    expect(longM.rewardPoints).toBe(150);
    expect(longM.rr).toBe(3);

    const shortM = computePositionMetrics("short", 24000, 24050, 23900);
    expect(shortM.valid).toBe(true);
    expect(shortM.rr).toBe(2);

    const defLong = buildDefaultPosition("long", 24000.03, 1000, 2000, 5, 100, 0.05);
    expect(defLong.stop).toBeLessThan(defLong.entry);
    expect(defLong.target).toBeGreaterThan(defLong.entry);
  });

  it("computes Fibonacci retracement levels, extended lines, and range metrics", () => {
    const fibs = computeFibLevels(24000, 24100);
    expect(fibs.find((f) => f.ratio === 0.5)?.price).toBeCloseTo(24050);
    expect(fibs.find((f) => f.ratio === 0)?.price).toBeCloseTo(24100);
    expect(fibs.find((f) => f.ratio === 1)?.price).toBeCloseTo(24000);

    const ext = extendLineEndpoints(100, 100, 200, 100, 800, 600, true);
    expect(ext.sx).toBeLessThan(0);
    expect(ext.ex).toBeGreaterThan(800);

    const range = computeRangeMetrics(24000, 24120, 1735789500, 1735791300, [
      { time: 1735789500 as never, open: 1, high: 1, low: 1, close: 1, volume: 0 },
      { time: 1735789800 as never, open: 1, high: 1, low: 1, close: 1, volume: 0 },
    ]);
    expect(range.points).toBe(120);
    expect(range.pct).toBeCloseTo(0.5);
    expect(range.barsCount).toBe(2);
    expect(range.durationText).toBe("30m");
  });
});
