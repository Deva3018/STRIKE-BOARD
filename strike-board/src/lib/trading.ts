import type { Trade } from "../db";

export type NewTradeInput = {
  symbol: string;
  side: "LONG" | "SHORT";
  entry: number;
  stop?: number;
  target?: number;
  quantity: number;
  brokerage: number;
  notes?: string;
};

export function validateNewTrade(input: NewTradeInput): string | null {
  if (!Number.isFinite(input.entry) || input.entry <= 0) {
    return "Enter a valid positive entry price";
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    return "Enter a valid positive quantity";
  }
  if (!Number.isFinite(input.brokerage) || input.brokerage < 0) {
    return "Brokerage cannot be negative";
  }
  if (input.stop !== undefined) {
    if (!Number.isFinite(input.stop) || input.stop <= 0) {
      return "Enter a valid stop-loss price";
    }
    if (
      (input.side === "LONG" && input.stop >= input.entry) ||
      (input.side === "SHORT" && input.stop <= input.entry)
    ) {
      return "Stop-loss is on the wrong side of entry";
    }
  }
  if (input.target !== undefined) {
    if (!Number.isFinite(input.target) || input.target <= 0) {
      return "Enter a valid target price";
    }
    if (
      (input.side === "LONG" && input.target <= input.entry) ||
      (input.side === "SHORT" && input.target >= input.entry)
    ) {
      return "Target is on the wrong side of entry";
    }
  }
  return null;
}

export function computeTradePnl(
  side: "LONG" | "SHORT",
  entry: number,
  exit: number,
  quantity: number,
  brokerage: number
): number {
  const gross = (side === "LONG" ? exit - entry : entry - exit) * quantity;
  return gross - brokerage;
}

export function computeUnrealizedPnl(trade: Trade, currentPrice: number): number {
  return computeTradePnl(trade.side, trade.entry, currentPrice, trade.quantity, trade.brokerage);
}

export type JournalStats = {
  totalClosed: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  maxDrawdown: number;
};

export function computeJournalStats(trades: Trade[]): JournalStats {
  const closed = trades
    .filter((t) => t.status === "CLOSED" && t.pnl !== undefined)
    .slice()
    .sort((a, b) => (a.exitTime ?? a.entryTime) - (b.exitTime ?? b.entryTime));

  let wins = 0;
  let losses = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let netPnl = 0;
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;

  for (const t of closed) {
    const pnl = t.pnl ?? 0;
    netPnl += pnl;
    if (pnl > 0) {
      wins++;
      grossProfit += pnl;
    } else if (pnl < 0) {
      losses++;
      grossLoss += Math.abs(pnl);
    }
    equity += pnl;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
  }

  const totalClosed = closed.length;
  const winRate = totalClosed > 0 ? (wins / totalClosed) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : null;

  return {
    totalClosed,
    wins,
    losses,
    winRate,
    netPnl,
    grossProfit,
    grossLoss,
    profitFactor,
    maxDrawdown,
  };
}

export function tradesToCsv(trades: Trade[]): string {
  const header = [
    "ID",
    "Symbol",
    "Side",
    "Status",
    "Entry",
    "Exit",
    "Stop",
    "Target",
    "Quantity",
    "Brokerage",
    "PnL",
    "EntryTime",
    "ExitTime",
    "Notes",
  ].join(",");

  const esc = (v: string | number | undefined) => {
    if (v === undefined) return "";
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const rows = trades.map((t) =>
    [
      t.id,
      t.symbol,
      t.side,
      t.status,
      t.entry,
      t.exit,
      t.stop,
      t.target,
      t.quantity,
      t.brokerage,
      t.pnl !== undefined ? t.pnl.toFixed(2) : "",
      new Date(t.entryTime).toISOString(),
      t.exitTime ? new Date(t.exitTime).toISOString() : "",
      t.notes ?? "",
    ]
      .map(esc)
      .join(",")
  );

  return [header, ...rows].join("\n");
}

export type BackupPayload = {
  app: string;
  version: number;
  exportedAt: string;
  candles: unknown[];
  drawings: unknown[];
  trades: unknown[];
  sessions?: unknown[];
  datasetMeta?: unknown[];
};

export function validateBackupPayload(data: unknown): data is BackupPayload {
  if (!data || typeof data !== "object") return false;
  const obj = data as Record<string, unknown>;
  return (
    Array.isArray(obj.candles) &&
    Array.isArray(obj.drawings) &&
    Array.isArray(obj.trades) &&
    (obj.sessions === undefined || Array.isArray(obj.sessions))
  );
}
