import Papa from "papaparse";
import type { Candle } from "../db";

function parseEpochOrDatetime(rawDatetime: string, rawEpoch: string): number {
  const epoch = Number(rawEpoch);
  if (Number.isFinite(epoch) && epoch > 1e9) {
    return Math.floor(epoch > 1e11 ? epoch / 1000 : epoch);
  }

  const trimmed = rawDatetime.trim();
  const rawNumber = Number(trimmed);
  if (trimmed !== "" && Number.isFinite(rawNumber) && rawNumber > 1e9) {
    return Math.floor(rawNumber > 1e11 ? rawNumber / 1000 : rawNumber);
  }

  if (!trimmed) return NaN;

  // Normalize DD-MM-YYYY or DD/MM/YYYY into YYYY-MM-DD when needed
  let normalized = trimmed;
  const dmyMatch = normalized.match(/^(\d{2})[-/](\d{2})[-/](\d{4})(?:[ T](.+))?$/);
  if (dmyMatch) {
    const [, dd, mm, yyyy, rest] = dmyMatch;
    normalized = `${yyyy}-${mm}-${dd}${rest ? `T${rest}` : ""}`;
  } else {
    normalized = normalized.replace(/\//g, "-");
  }

  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/i.test(normalized);
  const isoCandidate = hasZone
    ? normalized.replace(" ", "T")
    : `${normalized.includes(" ") ? normalized.replace(" ", "T") : `${normalized}${normalized.includes("T") ? "" : "T09:15:00"}`}+05:30`;

  const parsed = Date.parse(isoCandidate);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : NaN;
}

export function parseCSVText(text: string, fileName: string, symbol: string): Promise<Candle[]> {
  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        try {
          const datasetId = `${symbol}-${fileName}`;
          const byTime = new Map<number, Candle>();

          result.data.forEach((row, index) => {
            const get = (...names: string[]) => {
              const key = Object.keys(row).find((k) =>
                names.includes(k.trim().toLowerCase())
              );
              return key ? String(row[key] ?? "") : "";
            };

            const rawDate = get("datetime", "timestamp", "time", "date");
            const rawEpoch = get("epoch", "unix", "unix_time");
            const time = parseEpochOrDatetime(rawDate, rawEpoch);

            const open = Number(get("open", "o"));
            const high = Number(get("high", "h"));
            const low = Number(get("low", "l"));
            const close = Number(get("close", "c"));
            const volume = Number(get("volume", "vol", "v") || 0) || 0;

            if (
              !Number.isFinite(time) ||
              ![open, high, low, close].every(Number.isFinite) ||
              high < Math.max(open, close, low) ||
              low > Math.min(open, close, high)
            ) {
              throw new Error(`Invalid OHLC or timestamp at CSV row ${index + 2}`);
            }

            byTime.set(time, {
              datasetId,
              symbol,
              time,
              open,
              high,
              low,
              close,
              volume,
            });
          });

          const rows = [...byTime.values()].sort((a, b) => a.time - b.time);
          if (!rows.length) {
            throw new Error("No candle rows found in CSV");
          }
          resolve(rows);
        } catch (err) {
          reject(err);
        }
      },
      error: (err: Error) => reject(err),
    });
  });
}

export async function parseCSVFile(file: File, symbol: string): Promise<Candle[]> {
  const text = await file.text();
  return parseCSVText(text, file.name, symbol);
}
