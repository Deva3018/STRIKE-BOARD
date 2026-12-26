# Strike Board — Local-First Chart & Replay Workstation

A responsive, local-first trading chart, historical replay, options premium comparison, and paper trading journal application built with React 19, TypeScript, Dexie (IndexedDB), and `lightweight-charts`. It does not connect to a broker or transmit real orders.

## Run Locally

Requires Node.js 20+.

```bash
npm install
npm run data:build
npm run dev
```

## Scripts

- `npm run dev` — Start Vite development server
- `npm run build` — Typecheck (`tsc -b`) and create production bundle
- `npm run preview` — Preview production bundle locally
- `npm run test` — Run unit tests with Vitest
- `npm run data:build` — Download and aggregate 2025–2026 NIFTY 50 & SENSEX 5m CSV packs into `public/data/`
- `npm run build:with-data` — Refresh historical CSV packs and build

## Key Features

- **Chart & Replay**: NIFTY 50 & SENSEX 5m base data aggregated into `5m`, `15m`, `30m`, `1h`, `4h`, and `1D` IST-aligned candles (`09:15 IST`), year filter (`2025–26`, `2025`, `2026`), persistent chart instance across tabs, timestamp-anchored replay across timeframes, and keyboard shortcuts (`Space` play/pause, `←`/`→` step candle, `Esc` cancel drawing).
- **Drawings**: Horizontal line, Trendline, Rectangle, and Long/Short Risk-Reward tools with live rubber-band preview, pan/zoom/resize synchronization, cross-timeframe timestamp mapping, individual removal, undo history, and confirmation before clearing.
- **Options Workspace**: Separate CE and PE premium charts scoped by index, expiry date, and strike, synchronized to the active index replay bar.
- **Paper Trading & Journal**: Simulated Long/Short positions with per-row exit controls, live unrealized P&L at LTP, notes, replay auto-SL/TP execution per instrument, journal filters, performance metrics (Net P&L, Win Rate, Profit Factor, Max Drawdown), CSV trade export, and full JSON backup/restore.
