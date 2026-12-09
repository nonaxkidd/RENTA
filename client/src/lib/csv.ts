// RFC 4180 CSV for exports (audit log, reports). Pair with lib/download.ts:
//   downloadBlob(csvBlob(toCsv(rows, columns)), "audit-log.csv")

export interface CsvColumn<T = Record<string, unknown>> {
  key: string;
  label: string;
  /** Computed value; defaults to row[key]. */
  value?: (row: T) => unknown;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  if (typeof value === "string") {
    // Spreadsheet formula injection guard (=, +, -, @, tab, CR at the start).
    return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return "";
  }
}

function escapeCell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Header row from `label`s, then one line per row; CRLF line endings. */
export function toCsv<T extends object = Record<string, unknown>>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const header = columns.map((column) => escapeCell(cellText(column.label))).join(",");
  const lines = rows.map((row) =>
    columns
      .map((column) => {
        const raw = column.value ? column.value(row) : (row as Record<string, unknown>)[column.key];
        return escapeCell(cellText(raw));
      })
      .join(","),
  );
  return [header, ...lines].join("\r\n");
}

/** CSV text as a UTF-8 Blob with a BOM so Excel shows ₱ and accented names correctly. */
export function csvBlob(csv: string): Blob {
  return new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
}
