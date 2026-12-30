import { cleanQueryParams } from "@/store/api/oryxOpsApi";

/** Saves a PIREP figure as CSV. Flight-log figures are never exported. */
export async function downloadCsv(path: string, query: object, token: string | null) {
  const params = new URLSearchParams(
    Object.entries(cleanQueryParams({ ...query, format: "csv" }) ?? {}).map(([k, v]) => [k, String(v)]),
  );
  const base = import.meta.env.VITE_API_URL || "/api";
  const response = await fetch(`${base}/v1/staff/stats/${path}?${params}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) throw new Error("Export failed");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `${path.replace("/", "-")}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
