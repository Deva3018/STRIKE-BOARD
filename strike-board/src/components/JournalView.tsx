import { useMemo, useState } from "react";
import type { Trade } from "../db";
import { computeJournalStats, tradesToCsv } from "../lib/trading";

type JournalViewProps = {
  trades: Trade[];
  onDeleteTrade: (id: number) => Promise<void>;
  onNotify: (msg: string) => void;
};

export function JournalView({ trades, onDeleteTrade, onNotify }: JournalViewProps) {
  const [filterSymbol, setFilterSymbol] = useState<string>("ALL");
  const [filterStatus, setFilterStatus] = useState<string>("ALL");

  const filtered = useMemo(() => {
    return trades
      .filter((t) => (filterSymbol === "ALL" ? true : t.symbol === filterSymbol))
      .filter((t) => (filterStatus === "ALL" ? true : t.status === filterStatus))
      .sort((a, b) => b.entryTime - a.entryTime);
  }, [trades, filterSymbol, filterStatus]);

  const stats = useMemo(() => computeJournalStats(filtered), [filtered]);

  const exportCsv = () => {
    if (!filtered.length) {
      onNotify("No trades to export");
      return;
    }
    const csv = tradesToCsv(filtered);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "strike-board-journal.csv";
    a.click();
    URL.revokeObjectURL(url);
    onNotify("Journal exported to CSV");
  };

  return (
    <section className="module-page">
      <div className="module-head">
        <div>
          <h2>Trading journal</h2>
          <p>Locally saved closed and open paper trades with performance metrics.</p>
        </div>
        <div className="journal-filters">
          <select
            aria-label="Filter by instrument"
            value={filterSymbol}
            onChange={(e) => setFilterSymbol(e.target.value)}
          >
            <option value="ALL">All instruments</option>
            <option value="NIFTY 50">NIFTY 50</option>
            <option value="SENSEX">SENSEX</option>
          </select>
          <select
            aria-label="Filter by status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="ALL">All statuses</option>
            <option value="CLOSED">Closed</option>
            <option value="OPEN">Open</option>
          </select>
          <button onClick={exportCsv}>⇩ Export CSV</button>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <small>NET REALIZED P&amp;L</small>
          <strong className={stats.netPnl >= 0 ? "positive" : "negative"}>
            {stats.netPnl >= 0 ? "+" : ""}₹{stats.netPnl.toFixed(2)}
          </strong>
        </div>
        <div className="stat-card">
          <small>WIN RATE</small>
          <strong>
            {stats.winRate.toFixed(1)}% ({stats.wins}/{stats.totalClosed})
          </strong>
        </div>
        <div className="stat-card">
          <small>PROFIT FACTOR</small>
          <strong>
            {stats.profitFactor === null
              ? "—"
              : stats.profitFactor === Infinity
              ? "∞"
              : stats.profitFactor.toFixed(2)}
          </strong>
        </div>
        <div className="stat-card">
          <small>MAX DRAWDOWN</small>
          <strong className="negative">₹{stats.maxDrawdown.toFixed(2)}</strong>
        </div>
      </div>

      <div className="journal-table">
        <div className="journal-row journal-header">
          <span>Instrument / Side</span>
          <span>Entry → Exit</span>
          <span>Qty</span>
          <span>Result</span>
          <span>Time</span>
          <span>Action</span>
        </div>
        {filtered.map((t) => (
          <div key={t.id ?? t.entryTime} className="journal-row">
            <span>
              <b>{t.symbol}</b>
              <small className={t.side === "LONG" ? "positive" : "negative"}>
                {t.side} · {t.status}
              </small>
              {t.notes && <small className="muted">{t.notes}</small>}
            </span>
            <span>
              ₹{t.entry.toFixed(2)} → {t.exit !== undefined ? `₹${t.exit.toFixed(2)}` : "Open"}
            </span>
            <span>{t.quantity}</span>
            <b className={(t.pnl ?? 0) >= 0 ? "positive" : "negative"}>
              {t.pnl === undefined ? "—" : `${t.pnl >= 0 ? "+" : ""}₹${t.pnl.toFixed(2)}`}
            </b>
            <span>{new Date(t.entryTime).toLocaleDateString()}</span>
            <span>
              {t.id !== undefined && (
                <button
                  aria-label={`Delete trade ${t.id}`}
                  onClick={() => void onDeleteTrade(t.id!)}
                >
                  Delete
                </button>
              )}
            </span>
          </div>
        ))}
        {!filtered.length && (
          <div className="empty-state">No trades match the selected filters.</div>
        )}
      </div>
    </section>
  );
}
