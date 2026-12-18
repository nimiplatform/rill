import type {
  CellValue,
  ColumnSchema,
  ColumnType,
  DataRow,
  Dataset,
  DimensionSpec,
  MeasureSpec,
} from './types';
import { generateRillId } from './seed';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?/;

export function sanitizeTableName(raw: string): string {
  const stripped = raw
    .replace(/\.(csv|json)$/i, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!stripped) return 'imported_dataset';
  return /^[0-9]/.test(stripped) ? `t_${stripped}` : stripped;
}

export function sanitizeColumnName(raw: string, fallbackIndex: number): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return `col_${fallbackIndex + 1}`;
  return /^[0-9]/.test(cleaned) ? `c_${cleaned}` : cleaned;
}

function toDisplayLabel(colName: string): string {
  return colName
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * RFC 4180 compliant CSV parser supporting quoted fields, embedded commas,
 * escaped double quotes (""), and CRLF/LF line breaks.
 */
export function parseCsvText(csvText: string): readonly (readonly string[])[] {
  const text = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function parseCellValue(raw: unknown): CellValue {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'boolean') return raw;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  if (trimmed.toLowerCase() === 'true') return true;
  if (trimmed.toLowerCase() === 'false') return false;
  if (ISO_DATE_RE.test(trimmed)) return trimmed.slice(0, 10);

  // Numeric parsing (allows optional leading $ and thousand commas like $1,240.50)
  const numericCandidate = trimmed.replace(/^\$/, '').replace(/,/g, '').replace(/%$/, '');
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(numericCandidate)) {
    const n = Number(numericCandidate);
    if (Number.isFinite(n)) return n;
  }
  return trimmed;
}

function inferColumnType(values: readonly CellValue[]): ColumnType {
  const nonNull = values.filter((v): v is Exclude<CellValue, null> => v !== null);
  if (nonNull.length === 0) return 'string';
  if (nonNull.every((v) => typeof v === 'number')) return 'number';
  if (nonNull.every((v) => typeof v === 'boolean')) return 'boolean';
  if (nonNull.every((v) => typeof v === 'string' && ISO_DATE_RE.test(v))) return 'date';
  return 'string';
}

function inferFormat(colName: string): MeasureSpec['format'] {
  const lower = colName.toLowerCase();
  if (/(pct|percent|rate|margin_pct|ratio)/.test(lower)) return 'percent';
  if (/(rev|revenue|gmv|profit|cost|cogs|mrr|arr|sales|price|amount|budget|margin|spend|aov)/.test(lower)) {
    return 'currency';
  }
  return 'compact';
}

export function buildDatasetFromRows(
  name: string,
  rawRows: readonly Readonly<Record<string, unknown>>[],
  existingTableNames: readonly string[] = [],
): Dataset {
  if (rawRows.length === 0) {
    throw new Error('Dataset contains no rows to import.');
  }

  const keyOrder: string[] = [];
  const seenKeys = new Set<string>();
  for (const r of rawRows) {
    for (const k of Object.keys(r)) {
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        keyOrder.push(k);
      }
    }
  }
  if (keyOrder.length === 0) {
    throw new Error('Dataset rows have no columns.');
  }

  const colMapping: { readonly rawKey: string; readonly cleanName: string }[] = [];
  const usedCols = new Set<string>();
  keyOrder.forEach((rawKey, idx) => {
    let clean = sanitizeColumnName(rawKey, idx);
    let suffix = 2;
    while (usedCols.has(clean)) {
      clean = `${clean}_${suffix}`;
      suffix += 1;
    }
    usedCols.add(clean);
    colMapping.push({ rawKey, cleanName: clean });
  });

  const rows: DataRow[] = rawRows.map((rawRow) => {
    const out: Record<string, CellValue> = {};
    for (const { rawKey, cleanName } of colMapping) {
      out[cleanName] = parseCellValue(rawRow[rawKey]);
    }
    return out;
  });

  const columns: ColumnSchema[] = colMapping.map(({ rawKey, cleanName }) => {
    const sampleValues = rows.slice(0, 100).map((r) => r[cleanName] ?? null);
    const type = inferColumnType(sampleValues);
    return {
      name: cleanName,
      label: rawKey.trim() || toDisplayLabel(cleanName),
      type,
    };
  });

  const dateColumn = columns.find((c) => c.type === 'date')?.name ?? null;
  const numericCols = columns.filter((c) => c.type === 'number');
  const stringCols = columns.filter((c) => c.type === 'string');

  const measures: MeasureSpec[] = numericCols.slice(0, 4).map((col, idx) => {
    const format = inferFormat(col.name);
    return {
      id: `m-imp-${idx + 1}-${col.name}`,
      label: col.label,
      description: `${format === 'percent' ? 'Average' : 'Sum'} of ${col.label}`,
      aggregation: format === 'percent' ? 'avg' : 'sum',
      column: col.name,
      format,
    };
  });

  if (measures.length === 0) {
    measures.push({
      id: 'm-imp-count',
      label: 'Row Count',
      description: 'Total rows in imported dataset',
      aggregation: 'count',
      column: columns[0]!.name,
      format: 'number',
    });
  }

  const dimensions: DimensionSpec[] = stringCols.slice(0, 4).map((col) => ({
    column: col.name,
    label: col.label,
  }));

  const baseTable = sanitizeTableName(name);
  const existingSet = new Set(existingTableNames.map((t) => t.toLowerCase()));
  let tableName = baseTable;
  let n = 2;
  while (existingSet.has(tableName.toLowerCase())) {
    tableName = `${baseTable}_${n}`;
    n += 1;
  }

  const now = new Date().toISOString();
  const displayName = name.replace(/\.(csv|json)$/i, '').trim() || toDisplayLabel(tableName);

  return {
    id: generateRillId('ds'),
    tableName,
    name: displayName,
    description: `Imported local dataset (${rows.length} rows × ${columns.length} columns).`,
    dateColumn,
    columns,
    measures,
    dimensions,
    rows,
    source: 'import',
    createdAt: now,
    updatedAt: now,
  };
}

export function importDatasetFromCsv(
  fileName: string,
  csvText: string,
  existingTableNames: readonly string[] = [],
): Dataset {
  const matrix = parseCsvText(csvText);
  if (matrix.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }
  const headers = matrix[0]!;
  const rawRows: Record<string, string>[] = [];
  for (let i = 1; i < matrix.length; i += 1) {
    const cells = matrix[i]!;
    const obj: Record<string, string> = {};
    headers.forEach((h, colIdx) => {
      const key = h.trim() || `col_${colIdx + 1}`;
      obj[key] = cells[colIdx] ?? '';
    });
    rawRows.push(obj);
  }
  return buildDatasetFromRows(fileName, rawRows, existingTableNames);
}

export function importDatasetFromJson(
  fileName: string,
  jsonText: string,
  existingTableNames: readonly string[] = [],
): Dataset {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON file. Expected an array of row objects or { rows: [...] }.');
  }
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { rows?: unknown }).rows)
      ? (parsed as { rows: unknown[] }).rows
      : null;

  if (!arr || arr.length === 0) {
    throw new Error('JSON must contain a non-empty array of record objects.');
  }

  const validObjects = arr.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === 'object' && !Array.isArray(item),
  );
  if (validObjects.length === 0) {
    throw new Error('JSON array must contain plain objects.');
  }
  return buildDatasetFromRows(fileName, validObjects, existingTableNames);
}

function escapeCsvCell(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeRowsToCsv(
  columns: readonly string[],
  rows: readonly DataRow[],
): string {
  const headerLine = columns.map((c) => escapeCsvCell(c)).join(',');
  const dataLines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(row[c])).join(','),
  );
  return [headerLine, ...dataLines].join('\r\n');
}

export function serializeRowsToJson(rows: readonly DataRow[]): string {
  return JSON.stringify(rows, null, 2);
}
