export async function checkVisionReadiness(baseUrl: string, token: string, request: typeof fetch = fetch): Promise<boolean> {
  const base = baseUrl.replace(/\/+$/, "");
  if (!base || !token) return false;
  try {
    const response = await request(`${base}/readyz`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return false;
    const result: unknown = await response.json();
    return typeof result === "object" && result !== null && "ready" in result && result.ready === true;
  } catch {
    return false;
  }
}
