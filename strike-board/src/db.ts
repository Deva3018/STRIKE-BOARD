import Dexie, { type Table } from "dexie";

export type SymbolName = "NIFTY 50" | "SENSEX";

export type Candle = {
  id?: number;
  datasetId: string;
  symbol: string;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type DrawingType =
  | "trend"
  | "hline"
  | "vline"
  | "ray"
  | "extline"
  | "rect"
  | "channel"
  | "fib"
  | "long"
  | "short"
  | "text"
  | "measure";

export type Drawing = {
  id?: number;
  symbol: string;
  type: DrawingType;
  p1: number;
  p2?: number;
  p3?: number;
  stop?: number;
  t1: number;
  t2?: number;
  t3?: number;
  text?: string;
  color?: string;
  fillColor?: string;
  fillOpacity?: number;
  lineWidth?: number;
  fontSize?: number;
  visible?: boolean;
  createdAt: number;
};

export type ChartPreferences = {
  upColor: string;
  downColor: string;
  wickUpColor: string;
  wickDownColor: string;
  showGrid: boolean;
  showWatermark: boolean;
  crosshairMode: "normal" | "magnet";
  tickSize: number;
  precision: number;
};

export const DEFAULT_CHART_PREFS: ChartPreferences = {
  upColor: "#089981",
  downColor: "#f23645",
  wickUpColor: "#089981",
  wickDownColor: "#f23645",
  showGrid: true,
  showWatermark: false,
  crosshairMode: "normal",
  tickSize: 0.05,
  precision: 2,
};

export type Trade = {
  id?: number;
  symbol: string;
  side: "LONG" | "SHORT";
  entry: number;
  exit?: number;
  stop?: number;
  target?: number;
  quantity: number;
  brokerage: number;
  status: "OPEN" | "CLOSED";
  entryTime: number;
  exitTime?: number;
  pnl?: number;
  notes?: string;
};

export type Session = {
  id?: number;
  name: string;
  symbol: string;
  timeframe: string;
  year?: string;
  replayIndex: number;
  replayTime?: number;
  updatedAt: number;
};

export type DatasetMeta = {
  datasetId: string;
  symbol: string;
  source: "pack" | "upload";
  rowCount: number;
  loadedAt: number;
};

class StrikeDB extends Dexie {
  candles!: Table<Candle, number>;
  drawings!: Table<Drawing, number>;
  trades!: Table<Trade, number>;
  sessions!: Table<Session, number>;
  datasetMeta!: Table<DatasetMeta, string>;

  constructor() {
    super("StrikeBoardLocal");

    this.version(1).stores({
      candles: "++id,datasetId,symbol,time,[datasetId+time]",
      drawings: "++id,symbol,type,createdAt",
    });

    this.version(2).stores({
      candles: "++id,datasetId,symbol,time,[datasetId+time]",
      drawings: "++id,symbol,type,createdAt",
      trades: "++id,symbol,status,entryTime",
      sessions: "++id,name,symbol,updatedAt",
    });

    this.version(3).stores({
      candles: "++id,datasetId,symbol,time,[datasetId+time]",
      drawings: "++id,symbol,type,createdAt",
      trades: "++id,symbol,status,entryTime",
      sessions: "++id,name,symbol,updatedAt",
      datasetMeta: "datasetId,symbol,source",
    });

    this.version(4).stores({
      candles: "++id,datasetId,symbol,time,[datasetId+time]",
      drawings: "++id,symbol,type,createdAt",
      trades: "++id,symbol,status,entryTime",
      sessions: "++id,name,symbol,updatedAt",
      datasetMeta: "datasetId,symbol,source",
    });
  }
}

export const db = new StrikeDB();
