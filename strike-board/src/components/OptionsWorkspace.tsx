import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { db, type Candle, type SymbolName } from "../db";
import {
  aggregateCandles,
  formatISTDateTime,
  formatISTTick,
  getBarCutoffTime,
  type Bar,
} from "../lib/aggregate";
import { parseCSVFile } from "../lib/csv";

function ChartMini({
  symbol,
  rows,
  cutoff,
}: {
  symbol: string;
  rows: Candle[];
  cutoff?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);

  const visibleBars = useMemo(() => {
    const filtered = cutoff !== undefined ? rows.filter((r) => r.time <= cutoff) : rows;
    return aggregateCandles(filtered, 5);
  }, [rows, cutoff]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const c = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#0b111b" },
        textColor: "#91a0b5",
        fontFamily: "Inter, system-ui, sans-serif",
      },
      grid: { vertLines: { color: "#1a2432" }, horzLines: { color: "#1a2432" } },
      localization: {
        timeFormatter: (t: UTCTimestamp) => formatISTDateTime(Number(t)),
      },
      rightPriceScale: { borderColor: "#29364a" },
      timeScale: {
        borderColor: "#29364a",
        timeVisible: true,
        tickMarkFormatter: (t: UTCTimestamp, tickType: number) =>
          formatISTTick(Number(t), tickType),
      },
    });

    const s = c.addSeries(CandlestickSeries, {
      upColor: "#18c98b",
      downColor: "#ed6269",
      wickUpColor: "#18c98b",
      wickDownColor: "#ed6269",
      borderUpColor: "#18c98b",
      borderDownColor: "#ed6269",
    });

    chartRef.current = c;
    seriesRef.current = s;

    return () => {
      c.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!seriesRef.current) return;
    seriesRef.current.setData(visibleBars);
    if (visibleBars.length) {
      chartRef.current?.timeScale().fitContent();
    }
  }, [visibleBars]);

  const lastClose = visibleBars.at(-1)?.close;

  return (
    <div className="mini-chart">
      <div className="mini-title">
        {symbol} · 5m · {visibleBars.length} bars
        {lastClose !== undefined ? ` · ₹${lastClose.toFixed(2)}` : ""}
      </div>
      <div ref={ref} className="mini-canvas" />
    </div>
  );
}

type OptionsWorkspaceProps = {
  symbol: SymbolName;
  bars: Bar[];
  tfMinutes: number;
  replayIndex: number;
  onOpenReplayControls: () => void;
  onNotify: (msg: string) => void;
};

export function OptionsWorkspace({
  symbol,
  bars,
  tfMinutes,
  replayIndex,
  onOpenReplayControls,
  onNotify,
}: OptionsWorkspaceProps) {
  const [strike, setStrike] = useState("26000");
  const [expiry, setExpiry] = useState("");
  const [optionRows, setOptionRows] = useState<Record<string, Candle[]>>({});

  const indexSlug = symbol === "NIFTY 50" ? "NIFTY" : "SENSEX";
  const expiryTag = expiry || "default";
  const ceName = `${indexSlug}-${expiryTag}-${strike}-CE`;
  const peName = `${indexSlug}-${expiryTag}-${strike}-PE`;

  const loadOption = useCallback(async (contractSymbol: string) => {
    const data = await db.candles.where("symbol").equals(contractSymbol).sortBy("time");
    setOptionRows((prev) => ({ ...prev, [contractSymbol]: data }));
  }, []);

  useEffect(() => {
    void loadOption(ceName);
    void loadOption(peName);
  }, [ceName, peName, loadOption]);

  const uploadOptionCsv = async (file: File | undefined, contractSymbol: string) => {
    if (!file) return;
    try {
      const parsed = await parseCSVFile(file, contractSymbol);
      // Replace existing candles for this exact contract slot so multiple uploads don't mix
      await db.transaction("rw", db.candles, db.datasetMeta, async () => {
        await db.candles.where("symbol").equals(contractSymbol).delete();
        await db.candles.bulkAdd(parsed);
        await db.datasetMeta.put({
          datasetId: parsed[0].datasetId,
          symbol: contractSymbol,
          source: "upload",
          rowCount: parsed.length,
          loadedAt: Date.now(),
        });
      });
      await loadOption(contractSymbol);
      onNotify(`${parsed.length.toLocaleString()} candles imported for ${contractSymbol}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Option CSV import failed");
    }
  };

  const activeBar = replayIndex > 0 ? bars[Math.min(replayIndex - 1, bars.length - 1)] : undefined;
  const cutoff = getBarCutoffTime(activeBar, tfMinutes);

  const contracts = [
    { name: ceName, label: `${strike} CE${expiry ? ` (${expiry})` : ""}`, tone: "green" },
    { name: peName, label: `${strike} PE${expiry ? ` (${expiry})` : ""}`, tone: "red" },
  ];

  return (
    <section className="module-page">
      <div className="module-head">
        <div>
          <h2>Options workspace</h2>
          <p>
            Separate CE and PE premium charts scoped by index, expiry, and strike. Import each
            contract&apos;s CSV.
          </p>
        </div>
        <div className="option-controls">
          <label>
            Strike
            <input value={strike} onChange={(e) => setStrike(e.target.value)} />
          </label>
          <label>
            Expiry
            <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </label>
        </div>
      </div>

      <div className="option-grid">
        {contracts.map((o) => (
          <div key={o.name} className="option-card">
            <div className="option-card-head">
              <b className={o.tone}>{o.label}</b>
              <label className="upload-small">
                Import CSV
                <input
                  type="file"
                  accept=".csv"
                  onChange={(e) => {
                    void uploadOptionCsv(e.target.files?.[0], o.name);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {optionRows[o.name]?.length ? (
              <ChartMini symbol={o.name} rows={optionRows[o.name]} cutoff={cutoff} />
            ) : (
              <div className="empty-chart">
                <span>▥</span>
                <b>No premium candles imported</b>
                <small>Upload {o.label} historical CSV to display its individual chart.</small>
              </div>
            )}
            <div className="sync-note">
              Replay alignment: index replay timestamp is the reference. Premium bars are shown up
              to the end of the active index bar; missing bars are not invented.
            </div>
          </div>
        ))}
      </div>

      <div className="sync-panel">
        <b>Index / premium synchronization</b>
        <span>
          {symbol} replay:{" "}
          {activeBar ? formatISTDateTime(Number(activeBar.time)) : "Latest / full dataset"}
        </span>
        <button onClick={onOpenReplayControls}>Open index replay controls</button>
      </div>
    </section>
  );
}
