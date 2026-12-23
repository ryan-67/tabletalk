export interface TableStatus {
  llm: boolean;
  model: string | null;
}

export const offlineStatus: TableStatus = { llm: false, model: null };

export function apiReachableHere(hostname = globalThis.location?.hostname): boolean {
  if (!hostname) return true;
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
}

/** Read /api/status. Any missing, non-JSON, or malformed reply means the static demo. */
export async function loadStatus(
  fetcher: typeof fetch = fetch,
  hostname = globalThis.location?.hostname,
): Promise<TableStatus> {
  if (!apiReachableHere(hostname)) return offlineStatus;
  try {
    const response = await fetcher("./api/status", { headers: { accept: "application/json" } });
    if (!response.ok) return offlineStatus;
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("application/json")) return offlineStatus;
    const body = (await response.json()) as Partial<TableStatus>;
    if (typeof body.llm !== "boolean") return offlineStatus;
    return {
      llm: body.llm,
      model: typeof body.model === "string" ? body.model : null,
    };
  } catch {
    return offlineStatus;
  }
}
