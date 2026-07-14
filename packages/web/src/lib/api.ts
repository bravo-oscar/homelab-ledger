const API = import.meta.env.VITE_API_URL ?? '';

// For plain <a href> links (export download, CSV template) that must respect
// VITE_API_URL when the API is served from a different origin, e.g. in dev.
export function apiUrl(path: string): string {
  return `${API}${path}`;
}

export async function jsonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = init?.body ? { 'Content-Type': 'application/json', ...(init.headers ?? {}) } : init?.headers;
  const response = await fetch(`${API}${path}`, { ...init, headers });
  if (!response.ok) {
    // Error bodies are usually JSON ({error}), but proxies/timeouts can return
    // HTML or empty bodies — fall back to the status line instead of throwing a
    // confusing JSON parse error that hides the real failure.
    let message = response.statusText || `Request failed (${response.status})`;
    try {
      const body = await response.json() as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // non-JSON body; keep the status line
    }
    throw new Error(message);
  }
  return response.json();
}
