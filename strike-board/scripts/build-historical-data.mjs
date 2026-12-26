import fs from 'node:fs/promises';
import path from 'node:path';
import Papa from 'papaparse';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public', 'data');
const SOURCES = [
  { key: 'nifty', repo: 'technovusin/nifty50-historical-data', prefix: 'NIFTY50', symbol: 'NIFTY 50' },
  { key: 'sensex', repo: 'technovusin/sensex-historical-data', prefix: 'SENSEX', symbol: 'SENSEX' },
];

function epochOf(row) {
  const n = Number(row.Epoch ?? row.epoch ?? row.unix);
  if (Number.isFinite(n) && n > 1e9) return Math.floor(n > 1e11 ? n / 1000 : n);
  const raw = String(row.Timestamp ?? row.timestamp ?? row.datetime ?? '');
  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/.test(raw);
  const parsed = Date.parse(hasZone ? raw : `${raw.replace(' ', 'T')}+05:30`);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : NaN;
}

function toISTParts(epoch) {
  const d = new Date(epoch * 1000 + 330 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    day: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    minute: d.getUTCHours() * 60 + d.getUTCMinutes(),
    datetime: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`,
  };
}

function buildFiveMinute(rows) {
  const byEpoch = new Map();
  for (const row of rows) {
    const epoch = epochOf(row);
    const open = Number(row.Open ?? row.open ?? row.o);
    const high = Number(row.High ?? row.high ?? row.h);
    const low = Number(row.Low ?? row.low ?? row.l);
    const close = Number(row.Close ?? row.close ?? row.c);
    const volume = Number(row.Volume ?? row.volume ?? row.vol ?? 0) || 0;
    if (!Number.isFinite(epoch) || ![open, high, low, close].every(Number.isFinite)) continue;
    if (high < Math.max(open, close, low) || low > Math.min(open, close, high)) continue;
    byEpoch.set(epoch, { epoch, open, high, low, close, volume });
  }
  const sorted = [...byEpoch.values()].sort((a, b) => a.epoch - b.epoch);
  const buckets = new Map();
  for (const candle of sorted) {
    const p = toISTParts(candle.epoch);
    // Indian cash-market session starts at 09:15 IST. Keep only regular-session bars.
    if (p.minute < 555 || p.minute >= 930) continue;
    const slot = Math.floor((p.minute - 555) / 5);
    const key = `${p.day}-${slot}`;
    const bucketMinute = 555 + slot * 5;
    const bucketHour = String(Math.floor(bucketMinute / 60)).padStart(2, '0');
    const bucketMin = String(bucketMinute % 60).padStart(2, '0');
    const bucketStart = `${p.day}T${bucketHour}:${bucketMin}:00`;
    const current = buckets.get(key);
    if (!current) {
      buckets.set(key, { datetime: bucketStart, firstEpoch: candle.epoch, open: candle.open, high: candle.high, low: candle.low, close: candle.close, volume: candle.volume });
    } else {
      current.high = Math.max(current.high, candle.high);
      current.low = Math.min(current.low, candle.low);
      current.close = candle.close;
      current.volume += candle.volume;
    }
  }
  return [...buckets.values()].sort((a, b) => a.firstEpoch - b.firstEpoch);
}

async function getSourceRows(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'StrikeBoard-Historical-Data-Builder/1.0' }, signal: AbortSignal.timeout(25000) });
  if (!response.ok) {
    if (response.status === 404) return null;
    throw new Error(`${response.status} ${response.statusText} while fetching ${url}`);
  }
  const csv = await response.text();
  const parsed = Papa.parse(csv, { header: true, skipEmptyLines: true, dynamicTyping: false });
  if (parsed.errors?.length) console.warn(`CSV warnings for ${url}: ${parsed.errors.length}`);
  return parsed.data;
}

await fs.mkdir(OUT, { recursive: true });
for (const source of SOURCES) {
  for (const year of [2025, 2026]) {
    const months = year === 2025 ? [null] : Array.from({ length: 12 }, (_, i) => i + 1);
    const sourceRows = [];
    let missingMonths = 0;
    for (const month of months) {
      const suffix = month === null ? String(year) : `${year}-${String(month).padStart(2, '0')}`;
      const filename = `${source.prefix}_1min_${suffix}.csv`;
      const url = `https://raw.githubusercontent.com/${source.repo}/main/1min/${filename}`;
      try {
        const rows = await getSourceRows(url);
        if (!rows) { missingMonths++; console.warn(`Not published yet: ${filename}`); continue; }
        sourceRows.push(...rows);
        console.log(`Fetched ${source.key} ${suffix}: ${rows.length.toLocaleString()} one-minute rows`);
      } catch (error) {
        missingMonths++;
        console.warn(`Skipped ${filename}: ${error.message}`);
      }
    }
    if (!sourceRows.length) {
      console.warn(`No ${source.key} data available for ${year}; no output file written.`);
      continue;
    }
    const candles = buildFiveMinute(sourceRows);
    const output = path.join(OUT, `${source.key}_5m_${year}.csv`);
    const csv = Papa.unparse(candles.map(({ datetime, open, high, low, close, volume }) => ({ datetime, open, high, low, close, volume })));
    await fs.writeFile(output, `${csv}\n`, 'utf8');
    console.log(`Built ${path.relative(ROOT, output)}: ${candles.length.toLocaleString()} 5-minute candles${missingMonths ? ` (partial source coverage; ${missingMonths} source file(s) unavailable)` : ''}`);
  }
}
console.log('\nHistorical data build complete. Check the output counts and source coverage before using the files.');
