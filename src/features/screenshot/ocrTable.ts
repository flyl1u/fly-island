// Offline table reconstruction from OCR line boxes: rows by vertical overlap, columns by horizontal buckets.
// Outputs TSV for pasting into Excel and a conservative HTML <table> that keeps leading zeros as text.

export type TableSourceLine = { text: string; x: number; y: number; width: number; height: number };
export type OcrTable = { rows: string[][]; tsv: string; html: string };

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function groupRows(lines: TableSourceLine[]): TableSourceLine[][] {
  const sorted = [...lines].filter((line) => line.text.trim()).sort((a, b) => a.y + a.height / 2 - (b.y + b.height / 2) || a.x - b.x);
  const rows: TableSourceLine[][] = [];
  for (const line of sorted) {
    const center = line.y + line.height / 2;
    const last = rows[rows.length - 1];
    const anchor = last?.[0];
    const tolerance = anchor ? Math.max(4, Math.min(anchor.height, line.height) * 0.6) : 0;
    if (last && anchor && Math.abs(center - (anchor.y + anchor.height / 2)) <= tolerance) last.push(line);
    else rows.push([line]);
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x));
}

function mergeCells(row: TableSourceLine[]): TableSourceLine[] {
  // Adjacent fragments that overlap horizontally on the same visual row form one cell.
  const merged: TableSourceLine[] = [];
  for (const line of row) {
    const last = merged[merged.length - 1];
    if (last && line.x <= last.x + last.width + Math.max(6, last.height * 0.8)) {
      const gap = line.x - (last.x + last.width);
      const sep = gap > Math.max(2, last.height * 0.25) ? " " : "";
      const width = Math.max(last.x + last.width, line.x + line.width) - last.x;
      merged[merged.length - 1] = { text: `${last.text}${sep}${line.text}`, x: last.x, y: Math.min(last.y, line.y), width, height: Math.max(last.height, line.height) };
    } else {
      merged.push({ ...line });
    }
  }
  return merged;
}

export function buildTable(lines: TableSourceLine[]): OcrTable | null {
  const valid = lines.filter((line) => line.text.trim() && line.width > 0 && line.height > 0);
  if (valid.length < 4) return null;
  const grouped = groupRows(valid).map(mergeCells);
  if (grouped.length < 2) return null;
  const starts = grouped.flat().map((cell) => cell.x);
  const columns = [...starts].sort((a, b) => a - b).reduce<number[]>((acc, x) => {
    const last = acc[acc.length - 1];
    if (last === undefined || x - last > 18) acc.push(x);
    return acc;
  }, []);
  if (columns.length < 2) return null;
  const matrix = grouped.map((row) => {
    const cells = Array.from({ length: columns.length }, () => "");
    for (const cell of row) {
      let best = 0;
      for (let i = 0; i < columns.length; i += 1) {
        if (Math.abs(columns[i] - cell.x) < Math.abs(columns[best] - cell.x)) best = i;
      }
      cells[best] = cells[best] ? `${cells[best]} ${cell.text}` : cell.text;
    }
    return cells;
  });
  const filled = matrix.flat().filter(Boolean).length;
  if (filled < matrix.length * 2 || filled < 4) return null;
  const tsv = matrix.map((row) => row.join("\t")).join("\n");
  const html = `<table>${matrix.map((row) => `<tr>${row.map((cell) =>
    `<td style="mso-number-format:'\\@'">${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</table>`;
  return { rows: matrix, tsv, html };
}
