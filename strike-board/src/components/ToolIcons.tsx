import type { DrawingType } from "../db";

export type ActiveTool = "cursor" | DrawingType;

export const TOOL_DEFS: {
  tool: ActiveTool;
  name: string;
  hint: string;
}[] = [
  { tool: "cursor", name: "Cursor / Select", hint: "Select, move & resize drawings (Esc)" },
  { tool: "trend", name: "Trend Line", hint: "2 points: Trend line" },
  { tool: "hline", name: "Horizontal Line", hint: "1 click: Horizontal price level" },
  { tool: "vline", name: "Vertical Line", hint: "1 click: Vertical time marker" },
  { tool: "ray", name: "Ray", hint: "2 points: Ray extending forward" },
  { tool: "extline", name: "Extended Line", hint: "2 points: Infinite extended line" },
  { tool: "rect", name: "Rectangle", hint: "2 points: Price/time zone box" },
  { tool: "channel", name: "Parallel Channel", hint: "3 clicks: Base line + parallel width" },
  { tool: "fib", name: "Fib Retracement", hint: "2 points: Fibonacci retracement levels" },
  { tool: "long", name: "Long Position", hint: "Click & drag (or click) to place Long R:R" },
  { tool: "short", name: "Short Position", hint: "Click & drag (or click) to place Short R:R" },
  { tool: "text", name: "Text Annotation", hint: "1 click: Place editable text note" },
  { tool: "measure", name: "Price Range", hint: "2 points: Measure points, % & bars" },
];

export function ToolIcon({ tool }: { tool: ActiveTool }) {
  switch (tool) {
    case "cursor":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M10 3v14M3 10h14" strokeLinecap="round" strokeDasharray="2 2" />
          <circle cx="10" cy="10" r="2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "trend":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7">
          <line x1="4" y1="15" x2="16" y2="5" strokeLinecap="round" />
          <circle cx="4" cy="15" r="1.7" fill="currentColor" />
          <circle cx="16" cy="5" r="1.7" fill="currentColor" />
        </svg>
      );
    case "hline":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7">
          <line x1="2.5" y1="10" x2="17.5" y2="10" strokeLinecap="round" />
          <circle cx="10" cy="10" r="1.8" fill="currentColor" />
        </svg>
      );
    case "vline":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7">
          <line x1="10" y1="2.5" x2="10" y2="17.5" strokeLinecap="round" />
          <circle cx="10" cy="10" r="1.8" fill="currentColor" />
        </svg>
      );
    case "ray":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7">
          <line x1="4" y1="15" x2="17" y2="4" strokeLinecap="round" />
          <circle cx="4" cy="15" r="1.7" fill="currentColor" />
          <circle cx="10.5" cy="9.5" r="1.5" fill="currentColor" />
        </svg>
      );
    case "extline":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7">
          <line x1="2" y1="16.5" x2="18" y2="3.5" strokeLinecap="round" />
          <circle cx="7" cy="12.4" r="1.5" fill="currentColor" />
          <circle cx="13" cy="7.6" r="1.5" fill="currentColor" />
        </svg>
      );
    case "rect":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="3.5" y="5" width="13" height="10" rx="1" fill="currentColor" fillOpacity="0.12" />
        </svg>
      );
    case "channel":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <line x1="3" y1="11" x2="15" y2="4" strokeLinecap="round" />
          <line x1="5" y1="16" x2="17" y2="9" strokeLinecap="round" />
          <line x1="4" y1="13.5" x2="16" y2="6.5" strokeDasharray="2 2" />
        </svg>
      );
    case "fib":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <line x1="3" y1="4.5" x2="17" y2="4.5" />
          <line x1="3" y1="8.2" x2="17" y2="8.2" strokeOpacity="0.7" />
          <line x1="3" y1="11.8" x2="17" y2="11.8" strokeOpacity="0.7" />
          <line x1="3" y1="15.5" x2="17" y2="15.5" />
        </svg>
      );
    case "long":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
          <rect x="3" y="3.5" width="14" height="7" fill="#089981" fillOpacity="0.35" stroke="#089981" strokeWidth="1.2" />
          <rect x="3" y="10.5" width="14" height="6" fill="#f23645" fillOpacity="0.35" stroke="#f23645" strokeWidth="1.2" />
          <line x1="3" y1="10.5" x2="17" y2="10.5" stroke="#e8edf6" strokeWidth="1.2" />
        </svg>
      );
    case "short":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
          <rect x="3" y="3.5" width="14" height="6" fill="#f23645" fillOpacity="0.35" stroke="#f23645" strokeWidth="1.2" />
          <rect x="3" y="9.5" width="14" height="7" fill="#089981" fillOpacity="0.35" stroke="#089981" strokeWidth="1.2" />
          <line x1="3" y1="9.5" x2="17" y2="9.5" stroke="#e8edf6" strokeWidth="1.2" />
        </svg>
      );
    case "text":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M4.5 5h11M10 5v11M7.5 16h5" strokeLinecap="round" />
        </svg>
      );
    case "measure":
      return (
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="4" y="4" width="12" height="12" fill="currentColor" fillOpacity="0.12" strokeDasharray="2 2" />
          <path d="M10 14V6m0 0l-2.5 2.5M10 6l2.5 2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}
