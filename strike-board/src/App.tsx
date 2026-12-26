import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChartWorkspace } from "./components/ChartWorkspace";
import { JournalView } from "./components/JournalView";
import { OptionsWorkspace } from "./components/OptionsWorkspace";
import { PaperTrading } from "./components/PaperTrading";
import {
  db,
  DEFAULT_CHART_PREFS,
  type Candle,
  type ChartPreferences,
  type Drawing,
  type Session,
  type SymbolName,
  type Trade,
} from "./db";
import {
  aggregateCandles,
  findReplayIndexForTime,
  getISTYear,
  TF_MINUTES,
  type Timeframe,
} from "./lib/aggregate";
import { parseCSVFile, parseCSVText } from "./lib/csv";
import { generateSampleCandles } from "./lib/sampleData";
import {
  computeTradePnl,
  validateBackupPayload,
  validateNewTrade,
  type NewTradeInput,
} from "./lib/trading";

type Tab = "chart" | "options" | "trading" | "journal";
const PREFS_KEY = "strike_board_chart_prefs_v1";

function loadChartPrefs(): ChartPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_CHART_PREFS;
    return { ...DEFAULT_CHART_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CHART_PREFS;
  }
}

export default function App() {
  const restoreInput = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const [tab, setTab] = useState<Tab>("chart");
  const [full, setFull] = useState(false);
  const [symbol, setSymbol] = useState<SymbolName>("NIFTY 50");
  const [tf, setTf] = useState<Timeframe>("5m");
  const [year, setYear] = useState("2025-2026");

  const [rows, setRows] = useState<Candle[]>([]);
  const [otherSymbolLtp, setOtherSymbolLtp] = useState<Partial<Record<SymbolName, number>>>({});
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [drawingPast, setDrawingPast] = useState<Drawing[][]>([]);
  const [drawingFuture, setDrawingFuture] = useState<Drawing[][]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [chartPrefs, setChartPrefs] = useState<ChartPreferences>(loadChartPrefs);

  const [status, setStatus] = useState("Loading local data…");
  const [toast, setToast] = useState("");
  const [replayTime, setReplayTime] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);

  const updateChartPrefs = useCallback((next: ChartPreferences) => {
    setChartPrefs(next);
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const say = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current);
    }
    toastTimer.current = window.setTimeout(() => {
      setToast("");
      toastTimer.current = null;
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      setStatus(`Loading ${symbol}…`);
      const slug = symbol === "NIFTY 50" ? "nifty" : "sensex";

      for (const y of ["2025", "2026"]) {
        const fileName = `${slug}_5m_${y}.csv`;
        const datasetId = `${symbol}-${fileName}`;
        try {
          const existingMeta = await db.datasetMeta.get(datasetId);
          if (existingMeta) continue;

          const existingCount = await db.candles.where("datasetId").equals(datasetId).count();
          if (existingCount > 0) {
            await db.datasetMeta.put({
              datasetId,
              symbol,
              source: "pack",
              rowCount: existingCount,
              loadedAt: Date.now(),
            });
            continue;
          }

          const res = await fetch(`${import.meta.env.BASE_URL}data/${fileName}`);
          if (!res.ok) continue;
          const text = await res.text();
          const parsed = await parseCSVText(text, fileName, symbol);
          if (parsed.length) {
            await db.transaction("rw", db.candles, db.datasetMeta, async () => {
              await db.candles.where("datasetId").equals(datasetId).delete();
              await db.candles.bulkAdd(parsed);
              await db.datasetMeta.put({
                datasetId,
                symbol,
                source: "pack",
                rowCount: parsed.length,
                loadedAt: Date.now(),
              });
            });
          }
        } catch {
          // Historical pack is optional until built or imported
        }
      }

      if (!live) return;
      const data = await db.candles.where("symbol").equals(symbol).sortBy("time");
      setRows(data);
      setStatus(
        data.length
          ? `${data.length.toLocaleString()} local 5m candles`
          : "No market CSV loaded"
      );

      const symDrawings = await db.drawings.where("symbol").equals(symbol).toArray();
      setDrawings(symDrawings);
      setDrawingPast([]);
      setDrawingFuture([]);
      setReplayTime(null);
      setPlaying(false);

      const otherSym: SymbolName = symbol === "NIFTY 50" ? "SENSEX" : "NIFTY 50";
      const otherLast = await db.candles.where("symbol").equals(otherSym).reverse().first();
      setOtherSymbolLtp((prev) => ({
        ...prev,
        [otherSym]: otherLast?.close,
      }));
    })();
    return () => {
      live = false;
    };
  }, [symbol]);

  useEffect(() => {
    void db.trades.toArray().then(setTrades);
    void db.sessions.toArray().then(setSessions);
  }, []);

  const yearRows = useMemo(() => {
    if (year === "2025-2026") return rows;
    const targetYear = Number(year);
    return rows.filter((r) => getISTYear(r.time) === targetYear);
  }, [rows, year]);

  const bars = useMemo(
    () => aggregateCandles(yearRows, TF_MINUTES[tf]),
    [yearRows, tf]
  );

  const replayIndex = useMemo(
    () => findReplayIndexForTime(bars, replayTime),
    [bars, replayTime]
  );

  const shown = useMemo(
    () => (replayIndex > 0 ? bars.slice(0, replayIndex) : bars),
    [bars, replayIndex]
  );

  useEffect(() => {
    if (!playing || !bars.length) return;
    const id = window.setInterval(() => {
      setReplayTime((prevTime) => {
        const curIdx = findReplayIndexForTime(bars, prevTime);
        if (curIdx >= bars.length) {
          setPlaying(false);
          return prevTime;
        }
        const nextIdx = curIdx === 0 ? 1 : curIdx + 1;
        return Number(bars[Math.min(nextIdx, bars.length) - 1].time);
      });
    }, Math.max(40, 1000 / speed));
    return () => window.clearInterval(id);
  }, [playing, speed, bars]);

  const seekReplayIndex = useCallback(
    (nextIndex: number) => {
      if (nextIndex <= 0 || !bars.length) {
        setReplayTime(null);
        setPlaying(false);
        return;
      }
      const clamped = Math.min(bars.length, Math.max(1, nextIndex));
      setReplayTime(Number(bars[clamped - 1].time));
    },
    [bars]
  );

  const stepReplay = useCallback(
    (delta: number) => {
      if (!bars.length) return;
      const baseIdx = replayIndex === 0 ? bars.length : replayIndex;
      const nextIdx = Math.min(bars.length, Math.max(1, baseIdx + delta));
      setReplayTime(Number(bars[nextIdx - 1].time));
    },
    [bars, replayIndex]
  );

  useEffect(() => {
    const candle = shown.at(-1);
    if (!candle || replayIndex === 0) return;

    const matchingOpen = trades.filter((t) => t.status === "OPEN" && t.symbol === symbol);
    if (!matchingOpen.length) return;

    let cancelled = false;
    const run = async () => {
      let changed = false;
      for (const t of matchingOpen) {
        let fill: number | undefined;
        if (t.side === "LONG") {
          if (t.stop !== undefined && candle.low <= t.stop) fill = t.stop;
          else if (t.target !== undefined && candle.high >= t.target) fill = t.target;
        } else {
          if (t.stop !== undefined && candle.high >= t.stop) fill = t.stop;
          else if (t.target !== undefined && candle.low <= t.target) fill = t.target;
        }
        if (fill !== undefined && t.id !== undefined) {
          const pnl = computeTradePnl(t.side, t.entry, fill, t.quantity, t.brokerage);
          await db.trades.update(t.id, {
            exit: fill,
            exitTime: Number(candle.time) * 1000,
            status: "CLOSED",
            pnl,
          });
          changed = true;
        }
      }
      if (changed && !cancelled) {
        setTrades(await db.trades.toArray());
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [replayIndex, shown, trades, symbol]);

  const replaceSymbolDrawingsInDb = useCallback(
    async (list: Drawing[]) => {
      await db.drawings.where("symbol").equals(symbol).delete();
      if (list.length) {
        await db.drawings.bulkAdd(list.map(({ id: _id, ...x }) => x));
      }
    },
    [symbol]
  );

  const commitDrawings = useCallback(
    async (next: Drawing[], explicitPrevSnapshot?: Drawing[]) => {
      const prevSnap = (explicitPrevSnapshot ?? drawings).map(({ id: _id, ...x }) => ({ ...x }));
      setDrawingPast((h) => [...h, prevSnap].slice(-50));
      setDrawingFuture([]);
      setDrawings(next);
      await replaceSymbolDrawingsInDb(next);
    },
    [drawings, replaceSymbolDrawingsInDb]
  );

  const liveDrawings = useCallback((next: Drawing[]) => {
    setDrawings(next);
  }, []);

  const undoDrawings = useCallback(async () => {
    if (!drawingPast.length) {
      say("Nothing to undo");
      return;
    }
    const previous = drawingPast[drawingPast.length - 1];
    const currentSnap = drawings.map(({ id: _id, ...x }) => ({ ...x }));
    setDrawingPast((h) => h.slice(0, -1));
    setDrawingFuture((f) => [...f, currentSnap].slice(-50));
    setDrawings(previous);
    await replaceSymbolDrawingsInDb(previous);
    say("Undid drawing change");
  }, [drawingPast, drawings, replaceSymbolDrawingsInDb, say]);

  const redoDrawings = useCallback(async () => {
    if (!drawingFuture.length) {
      say("Nothing to redo");
      return;
    }
    const next = drawingFuture[drawingFuture.length - 1];
    const currentSnap = drawings.map(({ id: _id, ...x }) => ({ ...x }));
    setDrawingFuture((f) => f.slice(0, -1));
    setDrawingPast((h) => [...h, currentSnap].slice(-50));
    setDrawings(next);
    await replaceSymbolDrawingsInDb(next);
    say("Redid drawing change");
  }, [drawingFuture, drawings, replaceSymbolDrawingsInDb, say]);

  const importIndexCsv = useCallback(
    async (file?: File) => {
      if (!file) return;
      try {
        const parsed = await parseCSVFile(file, symbol);
        const datasetId = parsed[0].datasetId;
        await db.transaction("rw", db.candles, db.datasetMeta, async () => {
          await db.candles.where("datasetId").equals(datasetId).delete();
          await db.candles.bulkAdd(parsed);
          await db.datasetMeta.put({
            datasetId,
            symbol,
            source: "upload",
            rowCount: parsed.length,
            loadedAt: Date.now(),
          });
        });
        const refreshed = await db.candles.where("symbol").equals(symbol).sortBy("time");
        setRows(refreshed);
        setStatus(`${refreshed.length.toLocaleString()} local 5m candles`);
        say(`${parsed.length.toLocaleString()} candles imported for ${symbol}`);
      } catch (err) {
        say(err instanceof Error ? err.message : "CSV import failed");
      }
    },
    [symbol, say]
  );

  const loadSampleCsv = useCallback(async () => {
    const sample = generateSampleCandles(symbol);
    const datasetId = sample[0].datasetId;
    await db.transaction("rw", db.candles, db.datasetMeta, async () => {
      await db.candles.where("datasetId").equals(datasetId).delete();
      await db.candles.bulkAdd(sample);
      await db.datasetMeta.put({
        datasetId,
        symbol,
        source: "pack",
        rowCount: sample.length,
        loadedAt: Date.now(),
      });
    });
    const refreshed = await db.candles.where("symbol").equals(symbol).sortBy("time");
    setRows(refreshed);
    setStatus(`${refreshed.length.toLocaleString()} offline sample 5m candles`);
    say(`Loaded ${sample.length} offline sample candles for ${symbol}`);
  }, [symbol, say]);

  const saveSession = useCallback(
    async (name: string) => {
      await db.sessions.add({
        name,
        symbol,
        timeframe: tf,
        year,
        replayIndex,
        replayTime: replayTime ?? undefined,
        updatedAt: Date.now(),
      });
      setSessions(await db.sessions.toArray());
      say(`Session "${name}" saved`);
    },
    [symbol, tf, year, replayIndex, replayTime, say]
  );

  const resumeSession = useCallback(
    (saved: Session) => {
      setPlaying(false);
      if (saved.symbol === "NIFTY 50" || saved.symbol === "SENSEX") {
        setSymbol(saved.symbol);
      }
      if (saved.year) setYear(saved.year);
      if (saved.timeframe in TF_MINUTES) {
        setTf(saved.timeframe as Timeframe);
      }
      setReplayTime(saved.replayTime ?? null);
      say(`Resumed: ${saved.name}`);
    },
    [say]
  );

  const deleteSession = useCallback(
    async (id: number) => {
      await db.sessions.delete(id);
      setSessions(await db.sessions.toArray());
      say("Session deleted");
    },
    [say]
  );

  const openTrade = useCallback(
    async (input: NewTradeInput): Promise<boolean> => {
      const error = validateNewTrade(input);
      if (error) {
        say(error);
        return false;
      }
      const tr: Trade = {
        symbol: input.symbol,
        side: input.side,
        entry: input.entry,
        stop: input.stop,
        target: input.target,
        quantity: input.quantity,
        brokerage: input.brokerage,
        notes: input.notes,
        status: "OPEN",
        entryTime: Date.now(),
      };
      const id = await db.trades.add(tr);
      setTrades(await db.trades.toArray());
      say(`Paper ${input.side} position #${id} opened`);
      return true;
    },
    [say]
  );

  const closeTrade = useCallback(
    async (trade: Trade, exitVal: number) => {
      if (!Number.isFinite(exitVal) || exitVal <= 0) {
        say("Enter a valid exit price");
        return;
      }
      const pnl = computeTradePnl(trade.side, trade.entry, exitVal, trade.quantity, trade.brokerage);
      await db.trades.update(trade.id!, {
        exit: exitVal,
        exitTime: Date.now(),
        status: "CLOSED",
        pnl,
      });
      setTrades(await db.trades.toArray());
      say(`Position closed · P&L ${pnl >= 0 ? "+" : ""}₹${pnl.toFixed(2)}`);
    },
    [say]
  );

  const deleteTrade = useCallback(
    async (id: number) => {
      await db.trades.delete(id);
      setTrades(await db.trades.toArray());
      say("Trade deleted");
    },
    [say]
  );

  const exportBackup = async () => {
    const payload = {
      app: "StrikeBoard",
      version: 4,
      exportedAt: new Date().toISOString(),
      candles: await db.candles.toArray(),
      drawings: await db.drawings.toArray(),
      trades: await db.trades.toArray(),
      sessions: await db.sessions.toArray(),
      datasetMeta: await db.datasetMeta.toArray(),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload)], { type: "application/json" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "strike-board-backup.json";
    a.click();
    URL.revokeObjectURL(url);
    say("Backup exported");
  };

  const confirmAndRestoreBackup = async () => {
    const f = pendingRestoreFile;
    setPendingRestoreFile(null);
    if (!f) return;

    try {
      const parsed: unknown = JSON.parse(await f.text());
      if (!validateBackupPayload(parsed)) {
        throw new Error("Backup file is not a valid Strike Board backup");
      }

      await db.transaction(
        "rw",
        [db.candles, db.drawings, db.trades, db.sessions, db.datasetMeta],
        async () => {
          await db.candles.clear();
          await db.drawings.clear();
          await db.trades.clear();
          await db.sessions.clear();
          await db.datasetMeta.clear();

          if (parsed.candles.length) await db.candles.bulkAdd(parsed.candles as Candle[]);
          if (parsed.drawings.length) await db.drawings.bulkAdd(parsed.drawings as Drawing[]);
          if (parsed.trades.length) await db.trades.bulkAdd(parsed.trades as Trade[]);
          if (parsed.sessions?.length) await db.sessions.bulkAdd(parsed.sessions as Session[]);
          if (Array.isArray(parsed.datasetMeta) && parsed.datasetMeta.length) {
            await db.datasetMeta.bulkAdd(parsed.datasetMeta as never[]);
          }
        }
      );

      const refreshed = await db.candles.where("symbol").equals(symbol).sortBy("time");
      setRows(refreshed);
      setDrawingPast([]);
      setDrawingFuture([]);
      setDrawings(await db.drawings.where("symbol").equals(symbol).toArray());
      setTrades(await db.trades.toArray());
      setSessions(await db.sessions.toArray());
      setStatus(
        refreshed.length
          ? `${refreshed.length.toLocaleString()} local 5m candles`
          : "No market CSV loaded"
      );
      say("Backup restored successfully");
    } catch (err) {
      say(err instanceof Error ? err.message : "Restore failed");
    }
  };

  const latestPrices: Partial<Record<SymbolName, number>> = useMemo(
    () => ({
      ...otherSymbolLtp,
      [symbol]: shown.at(-1)?.close,
    }),
    [otherSymbolLtp, symbol, shown]
  );

  return (
    <main className={full ? "app fullscreen" : "app"}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">S</span>
          <span>
            STRIKE <b>BOARD</b>
          </span>
        </div>
        <nav className="navtabs" aria-label="Primary views">
          {(["chart", "options", "trading", "journal"] as const).map((x) => (
            <button
              key={x}
              className={tab === x ? "nav-active" : ""}
              onClick={() => setTab(x)}
            >
              {x.toUpperCase()}
            </button>
          ))}
        </nav>
        <div className="mode">
          <span className="live-dot" /> <span className="mode-text">PAPER · LOCAL</span>
        </div>
        <div className="topbar-actions">
          <button
            title="Export full JSON backup"
            aria-label="Export backup"
            onClick={() => void exportBackup()}
          >
            ⇩ <span className="btn-label">Backup</span>
          </button>
          <button
            title="Restore JSON backup"
            aria-label="Restore backup"
            onClick={() => restoreInput.current?.click()}
          >
            ⇧ <span className="btn-label">Restore</span>
          </button>
          <input
            ref={restoreInput}
            hidden
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setPendingRestoreFile(f);
              e.target.value = "";
            }}
          />
          <button
            aria-label={full ? "Exit fullscreen" : "Enter fullscreen"}
            title={full ? "Exit fullscreen" : "Enter fullscreen"}
            onClick={() => setFull((v) => !v)}
          >
            ⛶
          </button>
        </div>
      </header>

      <ChartWorkspace
        isActive={tab === "chart"}
        symbol={symbol}
        onSymbolChange={setSymbol}
        tf={tf}
        tfMinutes={TF_MINUTES[tf]}
        onTfChange={setTf}
        year={year}
        onYearChange={(nextYear) => {
          setYear(nextYear);
          setReplayTime(null);
          setPlaying(false);
        }}
        bars={bars}
        shown={shown}
        replayIndex={replayIndex}
        playing={playing}
        onSetPlaying={setPlaying}
        speed={speed}
        onSpeedChange={setSpeed}
        onStepReplay={stepReplay}
        onSeekReplayIndex={seekReplayIndex}
        status={status}
        drawings={drawings}
        canUndo={drawingPast.length > 0}
        canRedo={drawingFuture.length > 0}
        onCommitDrawings={commitDrawings}
        onLiveDrawings={liveDrawings}
        onUndoDrawings={undoDrawings}
        onRedoDrawings={redoDrawings}
        chartPrefs={chartPrefs}
        onUpdateChartPrefs={updateChartPrefs}
        sessions={sessions}
        onSaveSession={saveSession}
        onResumeSession={resumeSession}
        onDeleteSession={deleteSession}
        onImportCsv={importIndexCsv}
        onLoadSampleCsv={loadSampleCsv}
        onNotify={say}
        toast={toast}
      />

      {tab === "options" && (
        <OptionsWorkspace
          symbol={symbol}
          bars={bars}
          tfMinutes={TF_MINUTES[tf]}
          replayIndex={replayIndex}
          onOpenReplayControls={() => {
            setTab("chart");
            setPlaying(false);
          }}
          onNotify={say}
        />
      )}

      {tab === "trading" && (
        <PaperTrading
          activeSymbol={symbol}
          latestPrices={latestPrices}
          trades={trades}
          onOpenTrade={openTrade}
          onCloseTrade={closeTrade}
        />
      )}

      {tab === "journal" && (
        <JournalView
          trades={trades}
          onDeleteTrade={deleteTrade}
          onNotify={say}
        />
      )}

      {tab !== "chart" && toast && <div className="toast global-toast">{toast}</div>}

      {pendingRestoreFile && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3>Restore backup?</h3>
            <p>
              Restoring <b>{pendingRestoreFile.name}</b> will replace all local candles, drawings,
              trades, and sessions in IndexedDB.
            </p>
            <div className="modal-actions">
              <button onClick={() => setPendingRestoreFile(null)}>Cancel</button>
              <button className="danger-btn" onClick={() => void confirmAndRestoreBackup()}>
                Replace local data
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
