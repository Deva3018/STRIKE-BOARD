import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type UTCTimestamp,
} from "lightweight-charts";
import type { ChartPreferences, Drawing, Session, SymbolName } from "../db";
import {
  formatISTDateTime,
  formatISTTick,
  TIMEFRAMES,
  type Bar,
  type Timeframe,
} from "../lib/aggregate";
import {
  buildDefaultPosition,
  snapToTick,
  xToTimeExtrapolated,
} from "../lib/drawingMath";
import { DrawingInspector } from "./DrawingInspector";
import { DrawingOverlay, type DraftPreview } from "./DrawingOverlay";
import { TOOL_DEFS, ToolIcon, type ActiveTool } from "./ToolIcons";

type ChartWorkspaceProps = {
  isActive: boolean;
  symbol: SymbolName;
  onSymbolChange: (s: SymbolName) => void;
  tf: Timeframe;
  tfMinutes: number;
  onTfChange: (tf: Timeframe) => void;
  year: string;
  onYearChange: (y: string) => void;
  bars: Bar[];
  shown: Bar[];
  replayIndex: number;
  playing: boolean;
  onSetPlaying: (v: boolean | ((prev: boolean) => boolean)) => void;
  speed: number;
  onSpeedChange: (s: number) => void;
  onStepReplay: (delta: number) => void;
  onSeekReplayIndex: (nextIndex: number) => void;
  status: string;
  drawings: Drawing[];
  canUndo: boolean;
  canRedo: boolean;
  onCommitDrawings: (next: Drawing[], prevSnapshot?: Drawing[]) => Promise<void>;
  onLiveDrawings: (next: Drawing[]) => void;
  onUndoDrawings: () => Promise<void>;
  onRedoDrawings: () => Promise<void>;
  chartPrefs: ChartPreferences;
  onUpdateChartPrefs: (next: ChartPreferences) => void;
  sessions: Session[];
  onSaveSession: (name: string) => Promise<void>;
  onResumeSession: (session: Session) => void;
  onDeleteSession: (id: number) => Promise<void>;
  onImportCsv: (file?: File) => Promise<void>;
  onLoadSampleCsv: () => Promise<void>;
  onNotify: (msg: string) => void;
  toast: string;
};

export function ChartWorkspace({
  isActive,
  symbol,
  onSymbolChange,
  tf,
  tfMinutes,
  onTfChange,
  year,
  onYearChange,
  bars,
  shown,
  replayIndex,
  playing,
  onSetPlaying,
  speed,
  onSpeedChange,
  onStepReplay,
  onSeekReplayIndex,
  status,
  drawings,
  canUndo,
  canRedo,
  onCommitDrawings,
  onLiveDrawings,
  onUndoDrawings,
  onRedoDrawings,
  chartPrefs,
  onUpdateChartPrefs,
  sessions,
  onSaveSession,
  onResumeSession,
  onDeleteSession,
  onImportCsv,
  onLoadSampleCsv,
  onNotify,
  toast,
}: ChartWorkspaceProps) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const prevDatasetKey = useRef<string>("");
  const prefsRef = useRef<ChartPreferences>(chartPrefs);
  prefsRef.current = chartPrefs;

  const [tool, setTool] = useState<ActiveTool>("cursor");
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [hideAllDrawings, setHideAllDrawings] = useState(false);
  const [draft, setDraft] = useState<DraftPreview | null>(null);
  const [overlayTick, setOverlayTick] = useState(0);
  const [plotBounds, setPlotBounds] = useState({ width: 800, height: 500 });

  const [hoveredTime, setHoveredTime] = useState<number | null>(null);
  const [pinnedTime, setPinnedTime] = useState<number | null>(null);
  const [cursorPrice, setCursorPrice] = useState<number | null>(null);

  const [showSettings, setShowSettings] = useState(false);
  const [showDrawingsList, setShowDrawingsList] = useState(false);
  const [showSessions, setShowSessions] = useState(false);
  const [sessionName, setSessionName] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [editingTextIdx, setEditingTextIdx] = useState<number | null>(null);

  // Active creation gesture ref (supports click-and-drag AND click-click)
  const gestureRef = useRef<{
    startX: number;
    startY: number;
    startPt: { time: number; price: number };
  } | null>(null);

  const bumpOverlay = useCallback(() => {
    setOverlayTick((t) => (t + 1) % 1_000_000);
  }, []);

  // Reset selection when switching symbol
  useEffect(() => {
    setSelectedIdx(null);
    setDraft(null);
    setPinnedTime(null);
    setHoveredTime(null);
  }, [symbol]);

  // Initialize main TradingView Lightweight Chart once
  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const c = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#0b0f17" },
        textColor: "#94a3b8",
        fontFamily: "Inter, system-ui, sans-serif",
      },
      grid: {
        vertLines: { color: "#161f2e", visible: true },
        horzLines: { color: "#161f2e", visible: true },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#475569", style: 2, width: 1, labelBackgroundColor: "#1e293b" },
        horzLine: { color: "#475569", style: 2, width: 1, labelBackgroundColor: "#1e293b" },
      },
      localization: {
        timeFormatter: (t: UTCTimestamp) => formatISTDateTime(Number(t)),
      },
      rightPriceScale: {
        borderColor: "#1f2b3d",
        scaleMargins: { top: 0.08, bottom: 0.1 },
      },
      timeScale: {
        borderColor: "#1f2b3d",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 10,
        barSpacing: 9,
        tickMarkFormatter: (t: UTCTimestamp, tickType: number) =>
          formatISTTick(Number(t), tickType),
      },
      handleScroll: true,
      handleScale: true,
    });

    const s = c.addSeries(CandlestickSeries, {
      upColor: chartPrefs.upColor,
      downColor: chartPrefs.downColor,
      wickUpColor: chartPrefs.wickUpColor,
      wickDownColor: chartPrefs.wickDownColor,
      borderUpColor: chartPrefs.upColor,
      borderDownColor: chartPrefs.downColor,
      priceLineVisible: true,
      lastValueVisible: true,
      priceFormat: {
        type: "price",
        precision: chartPrefs.precision,
        minMove: chartPrefs.tickSize,
      },
    });

    chart.current = c;
    series.current = s;

    const updateBounds = () => {
      const priceW = c.priceScale("right").width();
      const timeH = c.timeScale().height();
      setPlotBounds({
        width: Math.max(0, el.clientWidth - priceW),
        height: Math.max(0, el.clientHeight - timeH),
      });
      bumpOverlay();
    };

    const onRangeChange = () => bumpOverlay();
    c.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);

    const onCrosshair = (p: MouseEventParams) => {
      if (!p.point || !series.current) {
        setHoveredTime(null);
        setCursorPrice(null);
        return;
      }
      const price = series.current.coordinateToPrice(p.point.y);
      setCursorPrice(price !== null ? snapToTick(price, prefsRef.current.tickSize) : null);
      setHoveredTime(p.time !== undefined ? Number(p.time) : null);
    };

    const onChartClick = (p: MouseEventParams) => {
      if (p.time !== undefined) {
        setPinnedTime(Number(p.time));
      }
      setSelectedIdx(null);
      setEditingTextIdx(null);
    };

    c.subscribeCrosshairMove(onCrosshair);
    c.subscribeClick(onChartClick);

    const ro = new ResizeObserver(updateBounds);
    ro.observe(el);

    let rafId = 0;
    const scheduleBump = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        updateBounds();
      });
    };
    el.addEventListener("pointermove", scheduleBump);
    el.addEventListener("wheel", scheduleBump, { passive: true });
    el.addEventListener("pointerup", scheduleBump);

    updateBounds();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      el.removeEventListener("pointermove", scheduleBump);
      el.removeEventListener("wheel", scheduleBump);
      el.removeEventListener("pointerup", scheduleBump);
      c.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      c.unsubscribeCrosshairMove(onCrosshair);
      c.unsubscribeClick(onChartClick);
      ro.disconnect();
      c.remove();
      chart.current = null;
      series.current = null;
    };
  }, [bumpOverlay]);

  // Apply chart customization preferences live
  useEffect(() => {
    if (!chart.current || !series.current) return;
    chart.current.applyOptions({
      grid: {
        vertLines: { color: "#161f2e", visible: chartPrefs.showGrid },
        horzLines: { color: "#161f2e", visible: chartPrefs.showGrid },
      },
      crosshair: {
        mode:
          chartPrefs.crosshairMode === "magnet"
            ? CrosshairMode.Magnet
            : CrosshairMode.Normal,
      },
    });
    series.current.applyOptions({
      upColor: chartPrefs.upColor,
      downColor: chartPrefs.downColor,
      wickUpColor: chartPrefs.wickUpColor,
      wickDownColor: chartPrefs.wickDownColor,
      borderUpColor: chartPrefs.upColor,
      borderDownColor: chartPrefs.downColor,
      priceFormat: {
        type: "price",
        precision: chartPrefs.precision,
        minMove: chartPrefs.tickSize,
      },
    });
  }, [chartPrefs]);

  // Update candle series data; only fitContent on symbol/year/timeframe change
  useEffect(() => {
    if (!series.current) return;
    series.current.setData(shown);
    const datasetKey = `${symbol}|${year}|${tf}|${shown.length > 0 ? "ready" : "empty"}`;
    if (prevDatasetKey.current !== datasetKey && shown.length > 0) {
      prevDatasetKey.current = datasetKey;
      chart.current?.timeScale().fitContent();
    }
    bumpOverlay();
  }, [shown, symbol, year, tf, bumpOverlay]);

  // Re-measure plot bounds when switching back to chart tab
  useEffect(() => {
    if (!isActive || !chart.current || !host.current) return;
    const priceW = chart.current.priceScale("right").width();
    const timeH = chart.current.timeScale().height();
    setPlotBounds({
      width: Math.max(0, host.current.clientWidth - priceW),
      height: Math.max(0, host.current.clientHeight - timeH),
    });
    bumpOverlay();
  }, [isActive, bumpOverlay]);

  // Keyboard shortcuts: Esc, Space, Arrows, Delete, Ctrl+Z, Ctrl+Y
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void onRedoDrawings();
        else void onUndoDrawings();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        void onRedoDrawings();
        return;
      }

      if (e.key === "Escape") {
        setDraft(null);
        gestureRef.current = null;
        setTool("cursor");
        setSelectedIdx(null);
        setEditingTextIdx(null);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedIdx !== null) {
        e.preventDefault();
        const next = drawings.filter((_, i) => i !== selectedIdx);
        setSelectedIdx(null);
        void onCommitDrawings(next);
        onNotify("Drawing deleted");
      } else if (e.code === "Space") {
        e.preventDefault();
        if (bars.length > 0) {
          if (replayIndex === 0) onSeekReplayIndex(1);
          onSetPlaying((p) => !p);
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        onSetPlaying(false);
        onStepReplay(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onSetPlaying(false);
        onStepReplay(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isActive,
    bars.length,
    replayIndex,
    selectedIdx,
    drawings,
    onSeekReplayIndex,
    onSetPlaying,
    onStepReplay,
    onUndoDrawings,
    onRedoDrawings,
    onCommitDrawings,
    onNotify,
  ]);

  const handleDragStateChange = useCallback((dragging: boolean) => {
    chart.current?.applyOptions({
      handleScroll: !dragging,
      handleScale: !dragging,
    });
  }, []);

  const visiblePriceSpan = useCallback((): number => {
    const activeSlice = replayIndex > 0 ? shown : bars;
    if (!activeSlice.length) return 200;
    const recent = activeSlice.slice(-60);
    let hi = -Infinity;
    let lo = Infinity;
    for (const b of recent) {
      if (b.high > hi) hi = b.high;
      if (b.low < lo) lo = b.low;
    }
    return Math.max(chartPrefs.tickSize * 20, hi - lo);
  }, [bars, shown, replayIndex, chartPrefs.tickSize]);

  const clientToPoint = useCallback(
    (clientX: number, clientY: number): { time: number; price: number } | null => {
      if (!host.current || !chart.current || !series.current) return null;
      const rect = host.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(plotBounds.width, clientX - rect.left));
      const y = Math.max(0, Math.min(plotBounds.height, clientY - rect.top));
      const rawPrice = series.current.coordinateToPrice(y);
      const time = xToTimeExtrapolated(x, shown, tfMinutes, chart.current.timeScale());
      if (rawPrice === null || time === null) return null;
      return { time, price: snapToTick(rawPrice, chartPrefs.tickSize) };
    },
    [plotBounds.width, plotBounds.height, shown, tfMinutes, chartPrefs.tickSize]
  );

  const commitNewDrawing = useCallback(
    async (newD: Drawing, autoSelect = true) => {
      const next = [...drawings, newD];
      await onCommitDrawings(next);
      setDraft(null);
      setTool("cursor");
      if (autoSelect) setSelectedIdx(next.length - 1);
      if (newD.type === "text") setEditingTextIdx(next.length - 1);
    },
    [drawings, onCommitDrawings]
  );

  // Capture pointer gestures when a drawing tool is active
  const onCapturePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool === "cursor") return;
    const pt = clientToPoint(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    gestureRef.current = { startX: e.clientX, startY: e.clientY, startPt: pt };

    if (!draft) {
      setDraft({ tool, points: [pt], hover: pt });
    } else {
      setDraft({ ...draft, hover: pt });
    }
  };

  const onCapturePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = clientToPoint(e.clientX, e.clientY);
    if (!pt) return;
    setCursorPrice(pt.price);
    setHoveredTime(pt.time);
    if (draft) {
      setDraft({ ...draft, hover: pt });
    }
  };

  const onCapturePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    gestureRef.current = null;
    if (!g || tool === "cursor") return;

    const endPt = clientToPoint(e.clientX, e.clientY) ?? g.startPt;
    const dist = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
    const dragged = dist >= 10;

    if (tool === "hline" || tool === "vline" || tool === "text") {
      void commitNewDrawing({
        symbol,
        type: tool,
        p1: endPt.price,
        t1: endPt.time,
        text: tool === "text" ? "Text note" : undefined,
        color: tool === "text" ? "#e2e8f0" : "#f5b942",
        lineWidth: 2,
        fontSize: 13,
        visible: true,
        createdAt: Date.now(),
      });
      return;
    }

    if (tool === "long" || tool === "short") {
      const pos = buildDefaultPosition(
        tool,
        g.startPt.price,
        g.startPt.time,
        endPt.time,
        tfMinutes,
        visiblePriceSpan(),
        chartPrefs.tickSize,
        dragged ? endPt.price : undefined
      );
      void commitNewDrawing({
        symbol,
        type: tool,
        p1: pos.entry,
        p2: pos.target,
        stop: pos.stop,
        t1: pos.t1,
        t2: pos.t2,
        color: tool === "long" ? "#089981" : "#f23645",
        fillColor: "#089981",
        fillOpacity: 0.22,
        lineWidth: 1,
        visible: true,
        createdAt: Date.now(),
      });
      return;
    }

    if (tool === "channel") {
      const existingPts = draft?.points ?? [];
      if (existingPts.length <= 1) {
        if (dragged) {
          setDraft({ tool: "channel", points: [g.startPt, endPt], hover: endPt });
          onNotify("Click to set parallel channel width");
        } else if (existingPts.length === 0) {
          setDraft({ tool: "channel", points: [endPt], hover: endPt });
        } else {
          setDraft({ tool: "channel", points: [existingPts[0], endPt], hover: endPt });
          onNotify("Click to set parallel channel width");
        }
        return;
      }
      // 3rd point completes channel
      void commitNewDrawing({
        symbol,
        type: "channel",
        p1: existingPts[0].price,
        t1: existingPts[0].time,
        p2: existingPts[1].price,
        t2: existingPts[1].time,
        p3: endPt.price,
        t3: endPt.time,
        color: "#3b82f6",
        fillColor: "#3b82f6",
        fillOpacity: 0.12,
        lineWidth: 2,
        visible: true,
        createdAt: Date.now(),
      });
      return;
    }

    // 2-point tools: trend, ray, extline, rect, fib, measure
    const pts = draft?.points ?? [];
    if (dragged || pts.length >= 2) {
      const pStart = pts[0] ?? g.startPt;
      const pEnd = endPt;
      void commitNewDrawing({
        symbol,
        type: tool,
        p1: pStart.price,
        t1: pStart.time,
        p2: pEnd.price,
        t2: pEnd.time,
        color: tool === "rect" ? "#a855f7" : tool === "fib" ? "#38bdf8" : "#f5b942",
        fillColor: tool === "rect" ? "#a855f7" : "#f5b942",
        fillOpacity: 0.14,
        lineWidth: 2,
        visible: true,
        createdAt: Date.now(),
      });
    } else {
      setDraft({ tool, points: [endPt], hover: endPt });
    }
  };

  // Interactive OHLC + points calculation from actual chart data
  const activeSlice = replayIndex > 0 ? shown : bars;
  const targetTime = hoveredTime ?? pinnedTime;
  const targetIdx = useMemo(() => {
    if (!activeSlice.length) return -1;
    if (targetTime === null) return activeSlice.length - 1;
    let best = activeSlice.length - 1;
    for (let i = activeSlice.length - 1; i >= 0; i--) {
      if (Number(activeSlice[i].time) <= targetTime) {
        best = i;
        break;
      }
    }
    return best;
  }, [activeSlice, targetTime]);

  const activeBar = targetIdx >= 0 ? activeSlice[targetIdx] : undefined;
  const prevBar = targetIdx > 0 ? activeSlice[targetIdx - 1] : undefined;
  const barMovePts =
    activeBar && prevBar
      ? activeBar.close - prevBar.close
      : activeBar
      ? activeBar.close - activeBar.open
      : 0;
  const barMovePct =
    activeBar && prevBar && prevBar.close !== 0
      ? (barMovePts / prevBar.close) * 100
      : activeBar && activeBar.open !== 0
      ? (barMovePts / activeBar.open) * 100
      : 0;
  const candleBull = activeBar ? activeBar.close >= activeBar.open : barMovePts >= 0;

  const selectedDrawing =
    selectedIdx !== null && drawings[selectedIdx] ? drawings[selectedIdx] : null;

  const handleSaveSession = async () => {
    const name = sessionName.trim() || `${symbol} ${tf} Replay`;
    await onSaveSession(name);
    setSessionName("");
  };

  return (
    <div className={isActive ? "chart-tab-root" : "chart-tab-root hidden-tab"}>
      {/* Clean TradingView / Groww style Top Chart Toolbar */}
      <section className="toolbar">
        <select
          aria-label="Market symbol"
          className="year-select symbol-select"
          value={symbol}
          onChange={(e) => onSymbolChange(e.target.value as SymbolName)}
        >
          <option value="NIFTY 50">NIFTY 50</option>
          <option value="SENSEX">SENSEX</option>
        </select>

        <span className="divider" />

        <div className="timeframes" role="group" aria-label="Timeframe">
          {TIMEFRAMES.map((t) => (
            <button
              key={t}
              className={tf === t ? "active" : ""}
              onClick={() => onTfChange(t)}
            >
              {t}
            </button>
          ))}
        </div>

        <span className="divider" />

        <select
          aria-label="Year filter"
          className="year-select"
          value={year}
          onChange={(e) => onYearChange(e.target.value)}
        >
          <option value="2025-2026">2025–26</option>
          <option value="2025">2025</option>
          <option value="2026">2026</option>
        </select>

        <span className="divider" />

        <button className="primary" onClick={() => fileInput.current?.click()}>
          ↑ Import CSV
        </button>
        <input
          ref={fileInput}
          hidden
          type="file"
          accept=".csv"
          onChange={(e) => {
            void onImportCsv(e.target.files?.[0]);
            e.target.value = "";
          }}
        />

        <button
          className={showDrawingsList ? "tool-active" : ""}
          onClick={() => {
            setShowDrawingsList((v) => !v);
            setShowSettings(false);
          }}
        >
          Drawings ({drawings.length})
        </button>

        <button
          className={showSettings ? "tool-active" : ""}
          onClick={() => {
            setShowSettings((v) => !v);
            setShowDrawingsList(false);
          }}
        >
          ⚙ Chart
        </button>

        <span className="toolbar-status muted">{status}</span>
      </section>

      <section className="chart-shell">
        {/* Left Vertical Drawing Toolbar */}
        <aside className="drawing-rail" aria-label="Drawing tools">
          {TOOL_DEFS.map((item) => (
            <button
              key={item.tool}
              title={item.hint}
              aria-label={item.name}
              className={tool === item.tool ? "rail-active" : ""}
              onClick={() => {
                setDraft(null);
                gestureRef.current = null;
                setTool(item.tool);
                if (item.tool !== "cursor") setSelectedIdx(null);
              }}
            >
              <ToolIcon tool={item.tool} />
            </button>
          ))}

          <div className="rail-sep" />

          <button
            title="Undo (Ctrl+Z)"
            aria-label="Undo drawing"
            disabled={!canUndo}
            onClick={() => void onUndoDrawings()}
          >
            ↶
          </button>
          <button
            title="Redo (Ctrl+Y)"
            aria-label="Redo drawing"
            disabled={!canRedo}
            onClick={() => void onRedoDrawings()}
          >
            ↷
          </button>
          <button
            title={hideAllDrawings ? "Show all drawings" : "Hide all drawings"}
            aria-label={hideAllDrawings ? "Show all drawings" : "Hide all drawings"}
            className={hideAllDrawings ? "tool-active" : ""}
            onClick={() => setHideAllDrawings((v) => !v)}
          >
            {hideAllDrawings ? "◡" : "◉"}
          </button>
          {!confirmClear ? (
            <button
              title="Clear all drawings"
              aria-label="Clear all drawings"
              disabled={!drawings.length}
              onClick={() => setConfirmClear(true)}
            >
              🗑
            </button>
          ) : (
            <button
              title="Confirm clear all drawings"
              aria-label="Confirm clear all drawings"
              className="danger-btn"
              onClick={() => {
                setConfirmClear(false);
                setSelectedIdx(null);
                void onCommitDrawings([]);
                onNotify("All drawings cleared");
              }}
              onMouseLeave={() => setConfirmClear(false)}
            >
              ✓
            </button>
          )}
        </aside>

        {/* Fullscreen Responsive Chart Area */}
        <div className="chart-area">
          {/* Interactive Candle OHLC + Cursor Price + Points HUD */}
          <div className="ohlc-hud">
            <div className="ohlc-hud-main">
              <strong className="hud-sym">
                {symbol} · {tf}
                {replayIndex > 0 ? <span className="replay-pill"> · REPLAY</span> : null}
              </strong>
              {activeBar ? (
                <div className="hud-values">
                  <span>
                    O <b className={candleBull ? "positive" : "negative"}>{activeBar.open.toFixed(chartPrefs.precision)}</b>
                  </span>
                  <span>
                    H <b className={candleBull ? "positive" : "negative"}>{activeBar.high.toFixed(chartPrefs.precision)}</b>
                  </span>
                  <span>
                    L <b className={candleBull ? "positive" : "negative"}>{activeBar.low.toFixed(chartPrefs.precision)}</b>
                  </span>
                  <span>
                    C <b className={candleBull ? "positive" : "negative"}>{activeBar.close.toFixed(chartPrefs.precision)}</b>
                  </span>
                  <span className={barMovePts >= 0 ? "positive" : "negative"}>
                    {barMovePts >= 0 ? "+" : ""}
                    {barMovePts.toFixed(chartPrefs.precision)} ({barMovePts >= 0 ? "+" : ""}
                    {barMovePct.toFixed(2)}%)
                  </span>
                </div>
              ) : (
                <span className="muted">No candle selected</span>
              )}
            </div>
            <div className="ohlc-hud-sub">
              {activeBar && <span>{formatISTDateTime(Number(activeBar.time))}</span>}
              {cursorPrice !== null && (
                <span>
                  Cursor: <b>{cursorPrice.toFixed(chartPrefs.precision)}</b>
                  {activeBar && (
                    <>
                      {" "}
                      ({cursorPrice - activeBar.close >= 0 ? "+" : ""}
                      {(cursorPrice - activeBar.close).toFixed(chartPrefs.precision)} pts)
                    </>
                  )}
                </span>
              )}
              {tool !== "cursor" && (
                <span className="active-tool-pill">
                  Tool: {TOOL_DEFS.find((t) => t.tool === tool)?.name} (Esc to exit)
                </span>
              )}
            </div>
          </div>

          <div ref={host} className="chart" />

          {!shown.length && (
            <div className="chart-empty-state">
              <b>No market candles loaded</b>
              <span>
                Import a CSV file, run <code>npm run data:build</code>, or load static offline sample
                data to inspect tools.
              </span>
              <div className="empty-actions">
                <button className="primary empty-demo-btn" onClick={() => fileInput.current?.click()}>
                  ↑ Import CSV
                </button>
                <button className="empty-demo-btn" onClick={() => void onLoadSampleCsv()}>
                  Load offline sample CSV
                </button>
              </div>
            </div>
          )}

          <DrawingOverlay
            chart={chart.current}
            series={series.current}
            containerEl={host.current}
            bars={shown}
            tfMinutes={tfMinutes}
            tickSize={chartPrefs.tickSize}
            precision={chartPrefs.precision}
            plotBounds={plotBounds}
            drawings={drawings}
            hideAll={hideAllDrawings}
            selectedIndex={selectedIdx}
            tool={tool}
            draft={draft}
            overlayTick={overlayTick}
            onSelect={(idx) => {
              setSelectedIdx(idx);
              if (idx === null) setEditingTextIdx(null);
            }}
            onDragStateChange={handleDragStateChange}
            onLiveUpdate={(idx, updated) => {
              const next = drawings.map((d, i) => (i === idx ? updated : d));
              onLiveDrawings(next);
            }}
            onCommitUpdate={(idx, updated, prevSnapshot) => {
              const next = drawings.map((d, i) => (i === idx ? updated : d));
              void onCommitDrawings(next, prevSnapshot);
            }}
            onEditTextRequest={(idx) => {
              setSelectedIdx(idx);
              setEditingTextIdx(idx);
            }}
          />

          {/* Pointer capture layer active only while placing a drawing */}
          {tool !== "cursor" && (
            <div
              className="drawing-capture"
              style={{ width: plotBounds.width, height: plotBounds.height }}
              onPointerDown={onCapturePointerDown}
              onPointerMove={onCapturePointerMove}
              onPointerUp={onCapturePointerUp}
            />
          )}

          {chartPrefs.showWatermark && <div className="chart-watermark">STRIKE BOARD</div>}

          {/* Selected Drawing Customization Inspector */}
          {selectedDrawing && selectedIdx !== null && (
            <DrawingInspector
              drawing={selectedDrawing}
              tickSize={chartPrefs.tickSize}
              precision={chartPrefs.precision}
              onChange={(updated) => {
                const next = drawings.map((d, i) => (i === selectedIdx ? updated : d));
                void onCommitDrawings(next);
              }}
              onDelete={() => {
                const next = drawings.filter((_, i) => i !== selectedIdx);
                setSelectedIdx(null);
                setEditingTextIdx(null);
                void onCommitDrawings(next);
                onNotify("Drawing deleted");
              }}
              onClose={() => {
                setSelectedIdx(null);
                setEditingTextIdx(null);
              }}
            />
          )}

          {/* Inline quick text editor when double-clicking or creating a Text Annotation */}
          {editingTextIdx !== null && drawings[editingTextIdx]?.type === "text" && (
            <div className="text-modal-mini" onPointerDown={(e) => e.stopPropagation()}>
              <input
                autoFocus
                type="text"
                value={drawings[editingTextIdx].text ?? ""}
                placeholder="Enter annotation..."
                onChange={(e) => {
                  const next = drawings.map((d, i) =>
                    i === editingTextIdx ? { ...d, text: e.target.value } : d
                  );
                  onLiveDrawings(next);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "Escape") {
                    void onCommitDrawings(drawings);
                    setEditingTextIdx(null);
                  }
                }}
              />
              <button
                className="primary"
                onClick={() => {
                  void onCommitDrawings(drawings);
                  setEditingTextIdx(null);
                }}
              >
                Done
              </button>
            </div>
          )}

          {/* Chart Settings Popover */}
          {showSettings && (
            <div className="floating-popover settings-popover" onPointerDown={(e) => e.stopPropagation()}>
              <div className="popover-head">
                <b>Chart Appearance &amp; Scale</b>
                <button onClick={() => setShowSettings(false)} aria-label="Close settings">
                  ✕
                </button>
              </div>
              <div className="settings-grid">
                <label>
                  Bullish Candle
                  <input
                    type="color"
                    value={chartPrefs.upColor}
                    onChange={(e) =>
                      onUpdateChartPrefs({
                        ...chartPrefs,
                        upColor: e.target.value,
                        wickUpColor: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Bearish Candle
                  <input
                    type="color"
                    value={chartPrefs.downColor}
                    onChange={(e) =>
                      onUpdateChartPrefs({
                        ...chartPrefs,
                        downColor: e.target.value,
                        wickDownColor: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Tick Size
                  <select
                    value={chartPrefs.tickSize}
                    onChange={(e) =>
                      onUpdateChartPrefs({ ...chartPrefs, tickSize: Number(e.target.value) })
                    }
                  >
                    {[0.01, 0.05, 0.1, 0.25, 0.5, 1].map((tk) => (
                      <option key={tk} value={tk}>
                        {tk}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Precision
                  <select
                    value={chartPrefs.precision}
                    onChange={(e) =>
                      onUpdateChartPrefs({ ...chartPrefs, precision: Number(e.target.value) })
                    }
                  >
                    {[0, 1, 2, 3].map((p) => (
                      <option key={p} value={p}>
                        {p} decimals
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Crosshair
                  <select
                    value={chartPrefs.crosshairMode}
                    onChange={(e) =>
                      onUpdateChartPrefs({
                        ...chartPrefs,
                        crosshairMode: e.target.value as "normal" | "magnet",
                      })
                    }
                  >
                    <option value="normal">Normal</option>
                    <option value="magnet">Magnet OHLC</option>
                  </select>
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={chartPrefs.showGrid}
                    onChange={(e) =>
                      onUpdateChartPrefs({ ...chartPrefs, showGrid: e.target.checked })
                    }
                  />
                  Show Grid Lines
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={chartPrefs.showWatermark}
                    onChange={(e) =>
                      onUpdateChartPrefs({ ...chartPrefs, showWatermark: e.target.checked })
                    }
                  />
                  Show Watermark
                </label>
              </div>
            </div>
          )}

          {/* Drawings Object Tree Popover */}
          {showDrawingsList && (
            <div className="floating-popover drawings-popover" onPointerDown={(e) => e.stopPropagation()}>
              <div className="popover-head">
                <b>Drawings ({drawings.length})</b>
                <button onClick={() => setShowDrawingsList(false)} aria-label="Close drawings list">
                  ✕
                </button>
              </div>
              <div className="session-list">
                {drawings.length ? (
                  drawings.map((d, i) => (
                    <div
                      key={d.id ?? `${d.createdAt}-${i}`}
                      className={`session-item ${selectedIdx === i ? "item-selected" : ""}`}
                    >
                      <div
                        style={{ cursor: "pointer", flex: 1 }}
                        onClick={() => setSelectedIdx(i)}
                      >
                        <b>{d.type.toUpperCase()}</b>
                        <small>
                          {d.type === "text"
                            ? d.text || "Note"
                            : `Price ${d.p1.toFixed(chartPrefs.precision)}`}
                        </small>
                      </div>
                      <div className="session-item-actions">
                        <button
                          onClick={() => {
                            const next = drawings.map((x, j) =>
                              j === i ? { ...x, visible: x.visible === false } : x
                            );
                            void onCommitDrawings(next);
                          }}
                        >
                          {d.visible === false ? "Show" : "Hide"}
                        </button>
                        <button
                          onClick={() => {
                            const next = drawings.filter((_, j) => j !== i);
                            if (selectedIdx === i) setSelectedIdx(null);
                            void onCommitDrawings(next);
                          }}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="muted">No drawings on {symbol}. Select a tool on the left rail.</div>
                )}
              </div>
            </div>
          )}

          {/* Saved Replay Sessions Popover */}
          {showSessions && (
            <div className="floating-popover session-popover" onPointerDown={(e) => e.stopPropagation()}>
              <div className="popover-head">
                <b>Saved Replay Sessions</b>
                <button onClick={() => setShowSessions(false)} aria-label="Close sessions">
                  ✕
                </button>
              </div>
              <div className="session-save-row">
                <input
                  type="text"
                  placeholder={`${symbol} ${tf} Replay`}
                  value={sessionName}
                  onChange={(e) => setSessionName(e.target.value)}
                />
                <button className="primary" onClick={() => void handleSaveSession()}>
                  Save
                </button>
              </div>
              <div className="session-list">
                {sessions.length ? (
                  sessions
                    .slice()
                    .sort((a, b) => b.updatedAt - a.updatedAt)
                    .map((s) => (
                      <div key={s.id ?? s.updatedAt} className="session-item">
                        <div>
                          <b>{s.name}</b>
                          <small>
                            {s.symbol} · {s.timeframe} ·{" "}
                            {s.replayTime ? formatISTDateTime(s.replayTime) : `Bar #${s.replayIndex}`}
                          </small>
                        </div>
                        <div className="session-item-actions">
                          <button
                            onClick={() => {
                              onResumeSession(s);
                              setShowSessions(false);
                            }}
                          >
                            Load
                          </button>
                          {s.id !== undefined && (
                            <button
                              aria-label={`Delete ${s.name}`}
                              onClick={() => void onDeleteSession(s.id!)}
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                ) : (
                  <div className="muted">No saved replay sessions yet.</div>
                )}
              </div>
            </div>
          )}

          {toast && <div className="toast">{toast}</div>}
        </div>
      </section>

      <footer className="replay-bar">
        <div className="replay-label">
          <span className="replay-dot" /> REPLAY
        </div>
        <div className="replay-controls">
          <button
            title="Step back 1 candle (←)"
            aria-label="Step back 1 candle"
            onClick={() => {
              onSetPlaying(false);
              onStepReplay(-1);
            }}
          >
            ⏮
          </button>
          <button
            className="play-button"
            aria-label={playing ? "Pause replay" : "Play replay"}
            onClick={() => {
              if (!bars.length) return;
              if (replayIndex === 0) onSeekReplayIndex(1);
              onSetPlaying((v) => !v);
            }}
          >
            {playing ? "Ⅱ Pause" : "▶ Play"}
          </button>
          <button
            title="Step forward 1 candle (→)"
            aria-label="Step forward 1 candle"
            onClick={() => {
              onSetPlaying(false);
              onStepReplay(1);
            }}
          >
            ⏭
          </button>
          <button
            title="Reset to latest"
            aria-label="Reset replay"
            onClick={() => {
              onSetPlaying(false);
              onSeekReplayIndex(0);
            }}
          >
            ↺ Reset
          </button>
        </div>
        <div className="replay-progress">
          <span>{replayIndex ? `${replayIndex}/${bars.length}` : `All ${bars.length} candles`}</span>
          <input
            aria-label="Replay candle slider"
            type="range"
            min="0"
            max={Math.max(1, bars.length)}
            value={replayIndex}
            onChange={(e) => {
              onSetPlaying(false);
              onSeekReplayIndex(Number(e.target.value));
            }}
          />
        </div>
        <select
          aria-label="Replay speed"
          value={speed}
          onChange={(e) => onSpeedChange(Number(e.target.value))}
        >
          {[1, 5, 15, 60, 300].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
        <button onClick={() => onSeekReplayIndex(0)}>Latest</button>
        <button onClick={() => setShowSessions((v) => !v)}>Sessions ({sessions.length})</button>
      </footer>
    </div>
  );
}
