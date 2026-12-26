import { useEffect, useState } from "react";
import type { SymbolName, Trade } from "../db";
import { computeUnrealizedPnl, type NewTradeInput } from "../lib/trading";

type PaperTradingProps = {
  activeSymbol: SymbolName;
  latestPrices: Partial<Record<SymbolName, number>>;
  trades: Trade[];
  onOpenTrade: (input: NewTradeInput) => Promise<boolean>;
  onCloseTrade: (trade: Trade, exitPrice: number) => Promise<void>;
};

export function PaperTrading({
  activeSymbol,
  latestPrices,
  trades,
  onOpenTrade,
  onCloseTrade,
}: PaperTradingProps) {
  const [formSymbol, setFormSymbol] = useState<SymbolName>(activeSymbol);
  const [tradeSide, setTradeSide] = useState<"LONG" | "SHORT">("LONG");
  const [entry, setEntry] = useState("");
  const [stop, setStop] = useState("");
  const [target, setTarget] = useState("");
  const [qty, setQty] = useState("1");
  const [brokerage, setBrokerage] = useState("40");
  const [notes, setNotes] = useState("");
  const [exitInputs, setExitInputs] = useState<Record<number, string>>({});

  useEffect(() => {
    setFormSymbol(activeSymbol);
  }, [activeSymbol]);

  const openTrades = trades.filter((t) => t.status === "OPEN");
  const closedTrades = trades.filter((t) => t.status === "CLOSED");
  const realized = closedTrades.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const formLtp = latestPrices[formSymbol];

  const handleCreate = async () => {
    const ok = await onOpenTrade({
      symbol: formSymbol,
      side: tradeSide,
      entry: Number(entry),
      stop: stop ? Number(stop) : undefined,
      target: target ? Number(target) : undefined,
      quantity: Number(qty),
      brokerage: brokerage ? Number(brokerage) : 0,
      notes: notes.trim() || undefined,
    });
    if (ok) {
      setEntry("");
      setStop("");
      setTarget("");
      setNotes("");
    }
  };

  return (
    <section className="module-page">
      <div className="module-head">
        <div>
          <h2>Paper trading</h2>
          <p>Simulated positions only. No broker orders are transmitted.</p>
        </div>
        <div className="pnl-summary">
          <small>REALIZED P&amp;L</small>
          <strong className={realized >= 0 ? "positive" : "negative"}>
            {realized >= 0 ? "+" : ""}₹{realized.toFixed(2)}
          </strong>
        </div>
      </div>

      <div className="trade-layout">
        <div className="trade-form">
          <h3>New paper position</h3>
          <div className="side-toggle">
            <button
              className={tradeSide === "LONG" ? "buy-selected" : ""}
              onClick={() => setTradeSide("LONG")}
            >
              BUY / LONG
            </button>
            <button
              className={tradeSide === "SHORT" ? "sell-selected" : ""}
              onClick={() => setTradeSide("SHORT")}
            >
              SELL / SHORT
            </button>
          </div>

          <label>
            Instrument
            <select
              value={formSymbol}
              onChange={(e) => setFormSymbol(e.target.value as SymbolName)}
            >
              <option value="NIFTY 50">NIFTY 50</option>
              <option value="SENSEX">SENSEX</option>
            </select>
          </label>

          <label>
            <div className="label-row">
              <span>Entry price</span>
              {formLtp !== undefined && (
                <button
                  type="button"
                  className="inline-link-btn"
                  onClick={() => setEntry(formLtp.toFixed(2))}
                >
                  Use LTP ({formLtp.toFixed(2)})
                </button>
              )}
            </div>
            <input
              type="number"
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
              placeholder={formLtp !== undefined ? formLtp.toFixed(2) : "Enter price"}
            />
          </label>

          <div className="form-two">
            <label>
              Stop-loss
              <input
                type="number"
                value={stop}
                onChange={(e) => setStop(e.target.value)}
                placeholder="Optional"
              />
            </label>
            <label>
              Target
              <input
                type="number"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="Optional"
              />
            </label>
          </div>

          <div className="form-two">
            <label>
              Quantity
              <input
                type="number"
                min="1"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </label>
            <label>
              Brokerage (₹)
              <input
                type="number"
                min="0"
                value={brokerage}
                onChange={(e) => setBrokerage(e.target.value)}
              />
            </label>
          </div>

          <label>
            Setup / Notes
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., VWAP pullback, ORB breakout"
            />
          </label>

          <button className="primary full-button" onClick={() => void handleCreate()}>
            + Open paper position
          </button>
        </div>

        <div className="trade-list">
          <h3>Open positions · {openTrades.length}</h3>
          {openTrades.length ? (
            openTrades.map((t) => {
              const rowId = t.id ?? t.entryTime;
              const ltp = latestPrices[t.symbol as SymbolName];
              const unrealized = ltp !== undefined ? computeUnrealizedPnl(t, ltp) : undefined;
              const inputVal = exitInputs[rowId] ?? "";

              return (
                <div key={rowId} className="trade-row">
                  <div>
                    <b className={t.side === "LONG" ? "positive" : "negative"}>
                      {t.side} · {t.symbol}
                    </b>
                    <small>
                      Entry ₹{t.entry.toFixed(2)} · Qty {t.quantity} · SL {t.stop ?? "—"} · Target{" "}
                      {t.target ?? "—"}
                    </small>
                    {unrealized !== undefined && (
                      <small className={unrealized >= 0 ? "positive" : "negative"}>
                        Unrealized: {unrealized >= 0 ? "+" : ""}₹{unrealized.toFixed(2)} (LTP ₹
                        {ltp!.toFixed(2)})
                      </small>
                    )}
                    {t.notes && <small className="muted">Note: {t.notes}</small>}
                  </div>
                  <div className="close-box">
                    <input
                      type="number"
                      aria-label={`Exit price for ${t.symbol} #${rowId}`}
                      placeholder="Exit price"
                      value={inputVal}
                      onChange={(e) =>
                        setExitInputs((prev) => ({ ...prev, [rowId]: e.target.value }))
                      }
                    />
                    <button
                      onClick={() => {
                        void onCloseTrade(t, Number(inputVal));
                        setExitInputs((prev) => {
                          const next = { ...prev };
                          delete next[rowId];
                          return next;
                        });
                      }}
                    >
                      Close
                    </button>
                    {ltp !== undefined && (
                      <button
                        title={`Close at current LTP (${ltp.toFixed(2)})`}
                        onClick={() => void onCloseTrade(t, ltp)}
                      >
                        @ LTP
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="empty-state">No open paper positions yet.</div>
          )}
        </div>
      </div>
    </section>
  );
}
