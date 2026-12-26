import type { Drawing } from "../db";
import { computePositionMetrics, snapToTick } from "../lib/drawingMath";

const COLOR_SWATCHES = [
  "#f5b942",
  "#089981",
  "#f23645",
  "#3b82f6",
  "#a855f7",
  "#e2e8f0",
];

type DrawingInspectorProps = {
  drawing: Drawing;
  tickSize: number;
  precision: number;
  onChange: (updated: Drawing) => void;
  onDelete: () => void;
  onClose: () => void;
};

export function DrawingInspector({
  drawing,
  tickSize,
  precision,
  onChange,
  onDelete,
  onClose,
}: DrawingInspectorProps) {
  const isPosition = drawing.type === "long" || drawing.type === "short";
  const hasFill =
    drawing.type === "rect" ||
    drawing.type === "channel" ||
    drawing.type === "long" ||
    drawing.type === "short" ||
    drawing.type === "text";

  const metrics =
    isPosition && drawing.stop !== undefined && drawing.p2 !== undefined
      ? computePositionMetrics(drawing.type as "long" | "short", drawing.p1, drawing.stop, drawing.p2)
      : null;

  return (
    <div className="drawing-inspector" onPointerDown={(e) => e.stopPropagation()}>
      <div className="inspector-group">
        <span className="inspector-tag">{drawing.type.toUpperCase()}</span>
      </div>

      {/* Line / Text color */}
      <div className="inspector-group" title="Line / Text Color">
        {COLOR_SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Color ${c}`}
            className={`swatch-btn ${(drawing.color ?? "#f5b942") === c ? "swatch-active" : ""}`}
            style={{ background: c }}
            onClick={() => onChange({ ...drawing, color: c })}
          />
        ))}
        <input
          type="color"
          aria-label="Custom stroke color"
          className="color-picker-mini"
          value={drawing.color ?? "#f5b942"}
          onChange={(e) => onChange({ ...drawing, color: e.target.value })}
        />
      </div>

      {/* Line thickness */}
      {drawing.type !== "text" && (
        <div className="inspector-group" title="Line thickness">
          {[1, 2, 3, 4].map((w) => (
            <button
              key={w}
              type="button"
              className={`mini-chip ${(drawing.lineWidth ?? 2) === w ? "chip-active" : ""}`}
              onClick={() => onChange({ ...drawing, lineWidth: w })}
            >
              {w}px
            </button>
          ))}
        </div>
      )}

      {/* Fill color & opacity */}
      {hasFill && (
        <div className="inspector-group" title="Background fill">
          <span className="inspector-label">Fill</span>
          <input
            type="color"
            aria-label="Background fill color"
            className="color-picker-mini"
            value={drawing.fillColor ?? (drawing.type === "short" || drawing.type === "long" ? "#089981" : "#f5b942")}
            onChange={(e) => onChange({ ...drawing, fillColor: e.target.value })}
          />
          <input
            type="range"
            aria-label="Fill opacity"
            min={0.05}
            max={0.6}
            step={0.05}
            value={drawing.fillOpacity ?? (isPosition ? 0.22 : 0.14)}
            onChange={(e) => onChange({ ...drawing, fillOpacity: Number(e.target.value) })}
            className="opacity-slider"
          />
        </div>
      )}

      {/* Long / Short Position exact numeric controls */}
      {isPosition && (
        <div className="inspector-group inspector-prices">
          <label>
            Entry
            <input
              type="number"
              step={tickSize}
              value={Number(drawing.p1.toFixed(precision))}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onChange({ ...drawing, p1: snapToTick(v, tickSize) });
                }
              }}
            />
          </label>
          <label>
            Stop
            <input
              type="number"
              step={tickSize}
              value={Number((drawing.stop ?? drawing.p1).toFixed(precision))}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onChange({ ...drawing, stop: snapToTick(v, tickSize) });
                }
              }}
            />
          </label>
          <label>
            Target
            <input
              type="number"
              step={tickSize}
              value={Number((drawing.p2 ?? drawing.p1).toFixed(precision))}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onChange({ ...drawing, p2: snapToTick(v, tickSize) });
                }
              }}
            />
          </label>
          {metrics && (
            <span className="inspector-rr">
              R:R {metrics.rr > 0 ? `1:${metrics.rr.toFixed(2)}` : "—"} · +
              {metrics.rewardPoints.toFixed(precision)} / -{metrics.riskPoints.toFixed(precision)} pts
            </span>
          )}
        </div>
      )}

      {/* Text Annotation inline edit */}
      {drawing.type === "text" && (
        <div className="inspector-group">
          <input
            type="text"
            aria-label="Annotation text"
            className="text-edit-input"
            value={drawing.text ?? ""}
            placeholder="Annotation text..."
            onChange={(e) => onChange({ ...drawing, text: e.target.value })}
          />
          <select
            aria-label="Text size"
            value={drawing.fontSize ?? 13}
            onChange={(e) => onChange({ ...drawing, fontSize: Number(e.target.value) })}
          >
            {[11, 13, 15, 18, 22].map((sz) => (
              <option key={sz} value={sz}>
                {sz}px
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Visibility & Delete */}
      <div className="inspector-group">
        <button
          type="button"
          title={drawing.visible === false ? "Show drawing" : "Hide drawing"}
          onClick={() => onChange({ ...drawing, visible: drawing.visible === false })}
        >
          {drawing.visible === false ? "Show" : "Hide"}
        </button>
        <button type="button" className="danger-btn" onClick={onDelete} title="Delete (Del)">
          Delete
        </button>
        <button type="button" onClick={onClose} aria-label="Close inspector">
          ✕
        </button>
      </div>
    </div>
  );
}
