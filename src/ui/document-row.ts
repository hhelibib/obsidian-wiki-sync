import type { DocumentCenterRow } from "../document-center";
import { primaryDocumentStatus } from "../document-center";

export function documentCenterStatusLabel(row: DocumentCenterRow): string {
  return primaryDocumentStatus(row);
}

export function documentCenterTargetLabel(row: DocumentCenterRow): string {
  const parts = [row.siteId, row.locale, row.remotePath].filter(Boolean);
  return parts.length ? parts.join(" / ") : "未映射";
}

export function documentCenterDiagnosticsLabel(row: DocumentCenterRow): string {
  if (row.diagnosticsSummary) return row.diagnosticsSummary;
  const notable = (row.diagnostics ?? []).filter((d) => d.severity !== "info");
  if (!notable.length) return "—";
  return notable.map((d) => d.code).join(", ");
}
