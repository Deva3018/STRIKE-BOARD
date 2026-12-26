import { useCallback, useRef } from "react";
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import type { Drawing } from "../db";
import type { Bar } from "../lib/aggregate";
import {
  computeFibLevels,
  computePositionMetrics,
  computeRangeMetrics,
  extendLineEndpoints,
  resolveTimeToX,
  snapToTick,
  xToTimeExtrapolated,
} from "../lib/drawingMath";
import type { ActiveTool } from "./ToolIcons";

export type DraftPreview = {
  tool: ActiveTool;
  points: { time: number; price: number }[];
  hover: { time: number; price: number } | null;
};

type DragKind =
  | "body"
  | "p1"
  | "p2"
  | "p3"
  | "rect-tl"
  | "rect-tr"
  | "rect-bl"
  | "rect-br"
  | "pos-entry"
  | "pos-stop"
  | "pos-target"
  | "pos-left"
  | "pos-right";

type DrawingOverlayProps = {
  chart: IChartApi | null;
  series: ISeriesApi<"Candlestick"> | null;
  containerEl: HTMLDivElement | null;
  bars: Bar[];
  tfMinutes: number;
  tickSize: number;
  precision: number;
  plotBounds: { width: number; height: number };
  drawings: Drawing[];
  hideAll: boolean;
  selectedIndex: number | null;
  tool: ActiveTool;
  draft: DraftPreview | null;
  overlayTick: number;
  onSelect: (idx: number | null) => void;
  onDragStateChange: (dragging: boolean) => void;
  onLiveUpdate: (idx: number, updated: Drawing) => void;
  onCommitUpdate: (idx: number, updated: Drawing, prevSnapshot: Drawing[]) => void;
  onEditTextRequest: (idx: number) => void;
};

export function DrawingOverlay({
  chart,
  series,
  containerEl,
  bars,
  tfMinutes,
  tickSize,
  precision,
  plotBounds,
  drawings,
  hideAll,
  selectedIndex,
  tool,
  draft,
  overlayTick,
  onSelect,
  onDragStateChange,
  onLiveUpdate,
  onCommitUpdate,
  onEditTextRequest,
}: DrawingOverlayProps) {
  void overlayTick;
  const drawingsSnapshotRef = useRef<Drawing[]>(drawings);
  drawingsSnapshotRef.current = drawings;

  const isInteractive = tool === "cursor";

  const toX = useCallback(
    (time: number): number | null => {
      if (!chart) return null;
      return resolveTimeToX(time, bars, tfMinutes, chart.timeScale());
    },
    [chart, bars, tfMinutes]
  );

  const toY = useCallback(
    (price: number): number | null => {
      if (!series) return null;
      return series.priceToCoordinate(price);
    },
    [series]
  );

  const clientToChartPoint = useCallback(
    (clientX: number, clientY: number): { time: number; price: number } | null => {
      if (!chart || !series || !containerEl) return null;
      const rect = containerEl.getBoundingClientRect();
      const x = Math.max(0, Math.min(plotBounds.width, clientX - rect.left));
      const y = Math.max(0, Math.min(plotBounds.height, clientY - rect.top));
      const rawPrice = series.coordinateToPrice(y);
      const time = xToTimeExtrapolated(x, bars, tfMinutes, chart.timeScale());
      if (rawPrice === null || time === null) return null;
      return { time, price: snapToTick(rawPrice, tickSize) };
    },
    [chart, series, containerEl, plotBounds.width, plotBounds.height, bars, tfMinutes, tickSize]
  );

  const startDrag = (
    e: React.PointerEvent,
    idx: number,
    kind: DragKind
  ) => {
    if (!isInteractive) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect(idx);

    const startPt = clientToChartPoint(e.clientX, e.clientY);
    if (!startPt) return;

    const snapshot = drawingsSnapshotRef.current.map((d) => ({ ...d }));
    const origin = { ...snapshot[idx] };
    let latest: Drawing = { ...origin };

    onDragStateChange(true);
    const minTimeStep = Math.max(60, tfMinutes * 60);

    const handleMove = (ev: PointerEvent) => {
      const cur = clientToChartPoint(ev.clientX, ev.clientY);
      if (!cur) return;

      const dt = cur.time - startPt.time;
      const dp = snapToTick(cur.price - startPt.price, tickSize);
      const next: Drawing = { ...origin };

      if (kind === "body") {
        next.t1 = origin.t1 + dt;
        next.p1 = snapToTick(origin.p1 + dp, tickSize);
        if (origin.t2 !== undefined) next.t2 = origin.t2 + dt;
        if (origin.p2 !== undefined) next.p2 = snapToTick(origin.p2 + dp, tickSize);
        if (origin.t3 !== undefined) next.t3 = origin.t3 + dt;
        if (origin.p3 !== undefined) next.p3 = snapToTick(origin.p3 + dp, tickSize);
        if (origin.stop !== undefined) next.stop = snapToTick(origin.stop + dp, tickSize);
      } else if (kind === "p1") {
        next.t1 = cur.time;
        next.p1 = cur.price;
      } else if (kind === "p2") {
        next.t2 = cur.time;
        next.p2 = cur.price;
      } else if (kind === "p3") {
        next.t3 = cur.time;
        next.p3 = cur.price;
      } else if (kind === "rect-tl" || kind === "rect-tr" || kind === "rect-bl" || kind === "rect-br") {
        const minT = Math.min(origin.t1, origin.t2 ?? origin.t1);
        const maxT = Math.max(origin.t1, origin.t2 ?? origin.t1);
        const maxP = Math.max(origin.p1, origin.p2 ?? origin.p1);
        const minP = Math.min(origin.p1, origin.p2 ?? origin.p1);
        if (kind === "rect-tl") {
          next.t1 = cur.time;
          next.p1 = cur.price;
          next.t2 = maxT;
          next.p2 = minP;
        } else if (kind === "rect-tr") {
          next.t1 = minT;
          next.p1 = cur.price;
          next.t2 = cur.time;
          next.p2 = minP;
        } else if (kind === "rect-bl") {
          next.t1 = cur.time;
          next.p1 = maxP;
          next.t2 = maxT;
          next.p2 = cur.price;
        } else {
          next.t1 = minT;
          next.p1 = maxP;
          next.t2 = cur.time;
          next.p2 = cur.price;
        }
      } else if (kind === "pos-target") {
        const entry = origin.p1;
        const clamped =
          origin.type === "long"
            ? Math.max(entry + tickSize, cur.price)
            : Math.min(entry - tickSize, cur.price);
        next.p2 = snapToTick(clamped, tickSize);
      } else if (kind === "pos-stop") {
        const entry = origin.p1;
        const clamped =
          origin.type === "long"
            ? Math.min(entry - tickSize, cur.price)
            : Math.max(entry + tickSize, cur.price);
        next.stop = snapToTick(clamped, tickSize);
      } else if (kind === "pos-entry") {
        const stop = origin.stop ?? origin.p1;
        const target = origin.p2 ?? origin.p1;
        const lo = Math.min(stop, target) + tickSize;
        const hi = Math.max(stop, target) - tickSize;
        next.p1 = snapToTick(Math.max(lo, Math.min(hi, cur.price)), tickSize);
      } else if (kind === "pos-left") {
        const rightT = origin.t2 ?? origin.t1 + minTimeStep;
        next.t1 = Math.min(rightT - minTimeStep, cur.time);
      } else if (kind === "pos-right") {
        next.t2 = Math.max(origin.t1 + minTimeStep, cur.time);
      }

      latest = next;
      onLiveUpdate(idx, next);
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      onDragStateChange(false);
      onCommitUpdate(idx, latest, snapshot);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  const renderHandle = (
    cx: number,
    cy: number,
    idx: number,
    kind: DragKind,
    stroke = "#2962ff",
    cursor = "grab"
  ) => (
    <circle
      key={`${idx}-${kind}`}
      cx={cx}
      cy={cy}
      r={6}
      fill="#0b121e"
      stroke={stroke}
      strokeWidth={2}
      style={{ pointerEvents: isInteractive ? "all" : "none", cursor }}
      onPointerDown={(e) => startDrag(e, idx, kind)}
    />
  );

  const renderSingleDrawing = (d: Drawing, idx: number, isPreview = false) => {
    if (!isPreview && d.visible === false) return null;
    const isSelected = !isPreview && selectedIndex === idx;
    const lw = d.lineWidth ?? 2;
    const stroke = d.color ?? "#f5b942";
    const fill = d.fillColor ?? stroke;
    const fillOp = d.fillOpacity ?? 0.14;
    const pe = isInteractive && !isPreview ? "all" : "none";
    const groupOpacity = isPreview ? 0.78 : 0.96;

    const x1 = toX(d.t1);
    const y1 = toY(d.p1);
    const x2 = d.t2 !== undefined ? toX(d.t2) : null;
    const y2 = d.p2 !== undefined ? toY(d.p2) : null;

    if (d.type === "hline") {
      if (y1 === null) return null;
      return (
        <g key={d.id ?? `h-${idx}`} opacity={groupOpacity}>
          <line
            x1={0}
            x2={plotBounds.width}
            y1={y1}
            y2={y1}
            stroke="transparent"
            strokeWidth={14}
            style={{ pointerEvents: pe, cursor: "ns-resize" }}
            onPointerDown={(e) => startDrag(e, idx, "body")}
          />
          <line
            x1={0}
            x2={plotBounds.width}
            y1={y1}
            y2={y1}
            stroke={stroke}
            strokeWidth={lw}
            strokeDasharray="6 4"
          />
          <rect
            x={plotBounds.width - 68}
            y={y1 - 10}
            width={64}
            height={19}
            rx={4}
            fill={stroke}
          />
          <text
            x={plotBounds.width - 36}
            y={y1 + 3}
            textAnchor="middle"
            fill="#090e17"
            fontSize="10"
            fontWeight="700"
          >
            {d.p1.toFixed(precision)}
          </text>
          {isSelected && renderHandle(plotBounds.width * 0.5, y1, idx, "body", stroke, "ns-resize")}
        </g>
      );
    }

    if (d.type === "vline") {
      if (x1 === null) return null;
      return (
        <g key={d.id ?? `v-${idx}`} opacity={groupOpacity}>
          <line
            x1={x1}
            x2={x1}
            y1={0}
            y2={plotBounds.height}
            stroke="transparent"
            strokeWidth={14}
            style={{ pointerEvents: pe, cursor: "ew-resize" }}
            onPointerDown={(e) => startDrag(e, idx, "body")}
          />
          <line
            x1={x1}
            x2={x1}
            y1={0}
            y2={plotBounds.height}
            stroke={stroke}
            strokeWidth={lw}
            strokeDasharray="5 4"
          />
          {isSelected && renderHandle(x1, plotBounds.height * 0.5, idx, "body", stroke, "ew-resize")}
        </g>
      );
    }

    if (d.type === "text") {
      if (x1 === null || y1 === null) return null;
      const textVal = d.text || "Note";
      const fontSize = d.fontSize ?? 13;
      const approxW = Math.max(46, textVal.length * (fontSize * 0.62) + 18);
      const boxH = fontSize + 14;
      return (
        <g
          key={d.id ?? `txt-${idx}`}
          opacity={groupOpacity}
          style={{ pointerEvents: pe, cursor: "move" }}
          onPointerDown={(e) => startDrag(e, idx, "body")}
          onDoubleClick={(e) => {
            if (!isPreview) {
              e.stopPropagation();
              onEditTextRequest(idx);
            }
          }}
        >
          <rect
            x={x1 - 4}
            y={y1 - boxH / 2}
            width={approxW}
            height={boxH}
            rx={6}
            fill={d.fillColor ?? "#111c2d"}
            fillOpacity={d.fillOpacity ?? 0.9}
            stroke={isSelected ? "#2962ff" : stroke}
            strokeWidth={isSelected ? 1.5 : 1}
          />
          <text
            x={x1 + 5}
            y={y1 + fontSize * 0.35}
            fill={stroke}
            fontSize={fontSize}
            fontWeight="600"
          >
            {textVal}
          </text>
        </g>
      );
    }

    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;

    if (d.type === "trend" || d.type === "ray" || d.type === "extline") {
      const pts =
        d.type === "trend"
          ? { sx: x1, sy: y1, ex: x2, ey: y2 }
          : extendLineEndpoints(x1, y1, x2, y2, plotBounds.width, plotBounds.height, d.type === "extline");
      return (
        <g key={d.id ?? `l-${idx}`} opacity={groupOpacity}>
          <line
            x1={pts.sx}
            y1={pts.sy}
            x2={pts.ex}
            y2={pts.ey}
            stroke="transparent"
            strokeWidth={14}
            style={{ pointerEvents: pe, cursor: "move" }}
            onPointerDown={(e) => startDrag(e, idx, "body")}
          />
          <line
            x1={pts.sx}
            y1={pts.sy}
            x2={pts.ex}
            y2={pts.ey}
            stroke={stroke}
            strokeWidth={lw}
          />
          {isSelected && (
            <>
              {renderHandle(x1, y1, idx, "p1", stroke)}
              {renderHandle(x2, y2, idx, "p2", stroke)}
            </>
          )}
        </g>
      );
    }

    if (d.type === "rect") {
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.max(4, Math.abs(x2 - x1));
      const rh = Math.max(4, Math.abs(y2 - y1));
      return (
        <g key={d.id ?? `r-${idx}`} opacity={groupOpacity}>
          <rect
            x={rx}
            y={ry}
            width={rw}
            height={rh}
            fill={fill}
            fillOpacity={fillOp}
            stroke={stroke}
            strokeWidth={lw}
            style={{ pointerEvents: pe, cursor: "move" }}
            onPointerDown={(e) => startDrag(e, idx, "body")}
          />
          {isSelected && (
            <>
              {renderHandle(rx, ry, idx, "rect-tl", stroke, "nwse-resize")}
              {renderHandle(rx + rw, ry, idx, "rect-tr", stroke, "nesw-resize")}
              {renderHandle(rx, ry + rh, idx, "rect-bl", stroke, "nesw-resize")}
              {renderHandle(rx + rw, ry + rh, idx, "rect-br", stroke, "nwse-resize")}
            </>
          )}
        </g>
      );
    }

    if (d.type === "channel") {
      const y3 = d.p3 !== undefined ? toY(d.p3) : y2 + 40;
      const offsetY = y3 !== null ? y3 - y2 : 40;
      const cx1 = x1;
      const cy1 = y1 + offsetY;
      const cx2 = x2;
      const cy2 = y2 + offsetY;
      const polyPts = `${x1},${y1} ${x2},${y2} ${cx2},${cy2} ${cx1},${cy1}`;

      return (
        <g key={d.id ?? `ch-${idx}`} opacity={groupOpacity}>
          <polygon
            points={polyPts}
            fill={fill}
            fillOpacity={fillOp}
            style={{ pointerEvents: pe, cursor: "move" }}
            onPointerDown={(e) => startDrag(e, idx, "body")}
          />
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={lw} />
          <line x1={cx1} y1={cy1} x2={cx2} y2={cy2} stroke={stroke} strokeWidth={lw} />
          <line
            x1={x1}
            y1={(y1 + cy1) / 2}
            x2={x2}
            y2={(y2 + cy2) / 2}
            stroke={stroke}
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.7}
          />
          {isSelected && (
            <>
              {renderHandle(x1, y1, idx, "p1", stroke)}
              {renderHandle(x2, y2, idx, "p2", stroke)}
              {renderHandle((cx1 + cx2) / 2, (cy1 + cy2) / 2, idx, "p3", stroke, "ns-resize")}
            </>
          )}
        </g>
      );
    }

    if (d.type === "fib") {
      const leftX = Math.min(x1, x2);
      const width = Math.max(40, Math.abs(x2 - x1));
      const levels = computeFibLevels(d.p1, d.p2!);
      const fibColors = ["#94a3b8", "#f59e0b", "#10b981", "#38bdf8", "#a855f7", "#ec4899", "#94a3b8"];

      return (
        <g key={d.id ?? `fib-${idx}`} opacity={groupOpacity}>
          <rect
            x={leftX}
            y={Math.min(y1, y2)}
            width={width}
            height={Math.max(4, Math.abs(y2 - y1))}
            fill={fill}
            fillOpacity={0.04}
            style={{ pointerEvents: pe, cursor: "move" }}
            onPointerDown={(e) => startDrag(e, idx, "body")}
          />
          <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={stroke}
            strokeWidth={1.2}
            strokeDasharray="3 3"
          />
          {levels.map((lvl, li) => {
            const ly = toY(lvl.price);
            if (ly === null) return null;
            const lc = fibColors[li % fibColors.length];
            return (
              <g key={lvl.ratio}>
                <line
                  x1={leftX}
                  x2={leftX + width}
                  y1={ly}
                  y2={ly}
                  stroke={lc}
                  strokeWidth={lw === 1 ? 1 : 1.3}
                />
                <text x={leftX + 5} y={ly - 3} fill={lc} fontSize="10" fontWeight="600">
                  {lvl.ratio} ({lvl.price.toFixed(precision)})
                </text>
              </g>
            );
          })}
          {isSelected && (
            <>
              {renderHandle(x1, y1, idx, "p1", stroke)}
              {renderHandle(x2, y2, idx, "p2", stroke)}
            </>
          )}
        </g>
      );
    }

    if (d.type === "measure") {
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.max(4, Math.abs(x2 - x1));
      const rh = Math.max(4, Math.abs(y2 - y1));
      const m = computeRangeMetrics(d.p1, d.p2!, d.t1, d.t2!, bars);
      const up = m.points >= 0;
      const tone = up ? "#089981" : "#f23645";
      const labelBg = up ? "#0c352d" : "#40171f";
      const midX = rx + rw / 2;
      const labelY = up ? Math.max(22, ry - 8) : Math.min(plotBounds.height - 10, ry + rh + 18);

      return (
        <g key={d.id ?? `m-${idx}`} opacity={groupOpacity}>
          <rect
            x={rx}
            y={ry}
            width={rw}
            height={rh}
            fill={tone}
            fillOpacity={0.14}
            stroke={tone}
            strokeWidth={1.2}
            strokeDasharray="4 3"
            style={{ pointerEvents: pe, cursor: "move" }}
            onPointerDown={(e) => startDrag(e, idx, "body")}
          />
          <line x1={midX} y1={y1} x2={midX} y2={y2} stroke={tone} strokeWidth={1.5} />
          <line x1={x1} y1={(y1 + y2) / 2} x2={x2} y2={(y1 + y2) / 2} stroke={tone} strokeWidth={1.5} />
          <rect
            x={Math.max(4, Math.min(plotBounds.width - 196, midX - 96))}
            y={labelY - 14}
            width={192}
            height={20}
            rx={5}
            fill={labelBg}
            stroke={tone}
            strokeWidth={1}
          />
          <text
            x={Math.max(100, Math.min(plotBounds.width - 100, midX))}
            y={labelY}
            textAnchor="middle"
            fill="#eef4fb"
            fontSize="10"
            fontWeight="700"
          >
            {up ? "+" : ""}
            {m.points.toFixed(precision)} ({up ? "+" : ""}
            {m.pct.toFixed(2)}%) · {m.barsCount} bars · {m.durationText}
          </text>
          {isSelected && (
            <>
              {renderHandle(x1, y1, idx, "p1", tone)}
              {renderHandle(x2, y2, idx, "p2", tone)}
            </>
          )}
        </g>
      );
    }

    if (d.type === "long" || d.type === "short") {
      const stopPrice = d.stop ?? d.p1;
      const targetPrice = d.p2 ?? d.p1;
      const ys = toY(stopPrice);
      const yt = y2;
      if (ys === null || yt === null) return null;

      const boxLeft = Math.min(x1, x2);
      const boxWidth = Math.max(28, Math.abs(x2 - x1));
      const metrics = computePositionMetrics(d.type, d.p1, stopPrice, targetPrice);

      const profitTop = Math.min(y1, yt);
      const profitH = Math.max(3, Math.abs(yt - y1));
      const riskTop = Math.min(y1, ys);
      const riskH = Math.max(3, Math.abs(ys - y1));

      const profitFill = d.fillColor ?? "#089981";
      const riskFill = "#f23645";
      const op = d.fillOpacity ?? 0.22;

      return (
        <g key={d.id ?? `pos-${idx}`} opacity={groupOpacity}>
          {/* Profit zone */}
          <rect
            x={boxLeft}
            y={profitTop}
            width={boxWidth}
            height={profitH}
            fill={profitFill}
            fillOpacity={op}
            stroke={profitFill}
            strokeWidth={isSelected ? 1.5 : 1}
            style={{ pointerEvents: pe, cursor: "move" }}
            onPointerDown={(e) => startDrag(e, idx, "body")}
          />
          {/* Risk / Stop-loss zone */}
          <rect
            x={boxLeft}
            y={riskTop}
            width={boxWidth}
            height={riskH}
            fill={riskFill}
            fillOpacity={op}
            stroke={riskFill}
            strokeWidth={isSelected ? 1.5 : 1}
            style={{ pointerEvents: pe, cursor: "move" }}
            onPointerDown={(e) => startDrag(e, idx, "body")}
          />
          {/* Entry horizontal divider */}
          <line
            x1={boxLeft}
            x2={boxLeft + boxWidth}
            y1={y1}
            y2={y1}
            stroke="#e8edf6"
            strokeWidth={1.4}
            style={{ pointerEvents: pe, cursor: "ns-resize" }}
            onPointerDown={(e) => startDrag(e, idx, "pos-entry")}
          />

          {/* Target label */}
          {boxWidth >= 70 && profitH >= 18 && (
            <text
              x={boxLeft + 6}
              y={d.type === "long" ? profitTop + 14 : profitTop + profitH - 6}
              fill="#6ee7b7"
              fontSize="10"
              fontWeight="700"
            >
              Target: {targetPrice.toFixed(precision)} (+{metrics.rewardPoints.toFixed(precision)} pts / +
              {metrics.rewardPct.toFixed(2)}%)
            </text>
          )}

          {/* Entry & R:R badge */}
          <rect
            x={boxLeft + 4}
            y={y1 - 10}
            width={Math.min(boxWidth - 8, 175)}
            height={19}
            rx={4}
            fill="#0d1522"
            fillOpacity={0.92}
            stroke={isSelected ? "#2962ff" : "#334763"}
            strokeWidth={1}
          />
          <text
            x={boxLeft + 10}
            y={y1 + 3}
            fill="#e8edf6"
            fontSize="10"
            fontWeight="700"
          >
            {d.type === "long" ? "LONG" : "SHORT"} · R:R{" "}
            {metrics.rr > 0 ? `1:${metrics.rr.toFixed(2)}` : "—"}
          </text>

          {/* Stop label */}
          {boxWidth >= 70 && riskH >= 18 && (
            <text
              x={boxLeft + 6}
              y={d.type === "long" ? riskTop + riskH - 6 : riskTop + 14}
              fill="#fda4af"
              fontSize="10"
              fontWeight="700"
            >
              Stop: {stopPrice.toFixed(precision)} (-{metrics.riskPoints.toFixed(precision)} pts / -
              {metrics.riskPct.toFixed(2)}%)
            </text>
          )}

          {/* Resize & adjustment handles */}
          {isSelected && (
            <>
              {renderHandle(boxLeft + boxWidth / 2, yt, idx, "pos-target", profitFill, "ns-resize")}
              {renderHandle(boxLeft + boxWidth / 2, ys, idx, "pos-stop", riskFill, "ns-resize")}
              {renderHandle(boxLeft, y1, idx, "pos-left", "#e8edf6", "ew-resize")}
              {renderHandle(boxLeft + boxWidth, y1, idx, "pos-right", "#e8edf6", "ew-resize")}
              {renderHandle(boxLeft + boxWidth / 2, y1, idx, "pos-entry", "#38bdf8", "ns-resize")}
            </>
          )}
        </g>
      );
    }

    return null;
  };

  // Construct synthetic Drawing for live preview while creating
  const renderDraftPreview = () => {
    if (!draft || !draft.hover || draft.tool === "cursor") return null;
    const pts = draft.points;
    const hv = draft.hover;

    if (pts.length === 0) return null;
    const p1 = pts[0];
    const p2 = pts[1] ?? hv;

    if (draft.tool === "channel") {
      const previewChannel: Drawing = {
        symbol: "",
        type: "channel",
        p1: p1.price,
        t1: p1.time,
        p2: p2.price,
        t2: p2.time,
        p3: pts.length >= 2 ? hv.price : p2.price,
        t3: pts.length >= 2 ? hv.time : p2.time,
        createdAt: 0,
      };
      return renderSingleDrawing(previewChannel, -1, true);
    }

    const previewDrawing: Drawing = {
      symbol: "",
      type: draft.tool,
      p1: p1.price,
      t1: p1.time,
      p2: hv.price,
      t2: hv.time,
      createdAt: 0,
    };
    return renderSingleDrawing(previewDrawing, -1, true);
  };

  return (
    <svg className="drawing-overlay">
      <defs>
        <clipPath id="strike-plot-clip">
          <rect x={0} y={0} width={plotBounds.width} height={plotBounds.height} />
        </clipPath>
      </defs>
      <g clipPath="url(#strike-plot-clip)">
        {!hideAll && drawings.map((d, idx) => renderSingleDrawing(d, idx, false))}
        {renderDraftPreview()}
      </g>
    </svg>
  );
}
