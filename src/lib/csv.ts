/**
 * Small dependency-free CSV utilities used by admin exports and CSV imports.
 * RFC 4180-style quoting, CRLF/LF, UTF-8 BOM tolerated.
 */

export type CsvRow = string[];

type CsvRecord = {
  /** Physical 1-based line in the input where this record starts. */
  line: number;
  cells: CsvRow;
};

/** Core parser that remembers the starting physical line of every record. */
function parseCsvRecords(input: string): CsvRecord[] {
  const text = input.replace(/^\uFEFF/, "");
  const records: CsvRecord[] = [];
  let row: CsvRow = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;

  const commitRecord = () => {
    row.push(field);
    field = "";
    // Skip fully empty lines.
    if (row.some((cell) => cell.trim() !== "")) {
      records.push({ line: recordLine, cells: row });
    }
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      commitRecord();
      line++;
      recordLine = line;
    } else {
      field += ch;
    }
  }
  // Last record without a trailing newline.
  if (field !== "" || row.length > 0) {
    commitRecord();
  }
  return records;
}

/** Strips a UTF-8 BOM and parses CSV text into rows. Empty lines are ignored. */
export function parseCsv(input: string): CsvRow[] {
  return parseCsvRecords(input).map((record) => record.cells);
}

/**
 * Parses CSV with a header row into records keyed by normalised header names
 * (trimmed, lower-cased, spaces/hyphens -> underscore). Duplicate or empty
 * headers are an error. `line` is the physical line where the record starts,
 * so it stays accurate when quoted fields contain line breaks.
 */
export function parseCsvWithHeader(input: string): {
  headers: string[];
  records: { line: number; values: Record<string, string> }[];
} {
  const parsed = parseCsvRecords(input);
  if (parsed.length === 0) return { headers: [], records: [] };

  const [headerRecord, ...dataRecords] = parsed;
  const headers = headerRecord!.cells.map((h) =>
    h.trim().toLowerCase().replace(/[\s-]+/g, "_"),
  );
  const seen = new Set<string>();
  for (const h of headers) {
    if (!h) throw new Error("CSV header contains an empty column name.");
    if (seen.has(h)) throw new Error(`CSV header has a duplicate column: "${h}".`);
    seen.add(h);
  }

  const records = dataRecords.map((record) => {
    const values: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      values[headers[c]!] = (record.cells[c] ?? "").trim();
    }
    return { line: record.line, values };
  });
  return { headers, records };
}

function escapeCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = value instanceof Date ? value.toISOString() : String(value);
  // Protect spreadsheet applications from formula injection.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Serialises rows (first row = header) to CSV text with CRLF line endings. */
export function toCsv(rows: unknown[][]): string {
  return rows.map((row) => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}

/** Normalises a CSV header name the same way as parseCsvWithHeader. */
export function normaliseHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[\s-]+/g, "_");
}
