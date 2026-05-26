export function pdfSafeText(value: unknown): string {
  return String(value ?? "")
    .replace(/\u00e2\u201a\u00b9|\u20b9/g, "Rs.")
    .replace(/\u00e2\u20ac[\u201d\u201c]|\u2014|\u2013/g, "-")
    .replace(/\u00e2\u20ac\u00a2|\u2022|\u00b7/g, " | ")
    .replace(/\u00e2\u20ac\u00a6|\u2026/g, "...")
    .replace(/\u00e2\u20ac[\u02dc\u2122]|\u2018|\u2019/g, "'")
    .replace(/\u00e2\u20ac[\u0153\u009d]|\u201c|\u201d/g, '"')
    .replace(/\u2192/g, "to")
    .replace(/\u00a0/g, " ")
    .replace(/[^\x09\x0a\x0d\x20-\x7e]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

export function pdfSafeRows(rows: string[][]): string[][] {
  return rows.map((row) => row.map(pdfSafeText));
}

export function formatPdfINR(value: number): string {
  if (!Number.isFinite(value)) return "INR 0";
  if (value >= 10000000) return `INR ${(value / 10000000).toFixed(2)} Cr`;
  if (value >= 100000) return `INR ${(value / 100000).toFixed(2)} L`;
  return `INR ${Math.round(value).toLocaleString("en-IN")}`;
}

export function patchJsPdfText<T extends { text: (...args: any[]) => any }>(doc: T): T {
  const originalText = doc.text.bind(doc);
  doc.text = ((text: unknown, ...args: any[]) => {
    const safeText = Array.isArray(text) ? text.map(pdfSafeText) : pdfSafeText(text);
    return originalText(safeText, ...args);
  }) as T["text"];
  return doc;
}

export function patchPdfLibPage<T extends { drawText: (...args: any[]) => any }>(page: T): T {
  const originalDrawText = page.drawText.bind(page);
  page.drawText = ((text: unknown, ...args: any[]) => originalDrawText(pdfSafeText(text), ...args)) as T["drawText"];
  return page;
}
