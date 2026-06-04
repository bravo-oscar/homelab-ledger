const API = import.meta.env.VITE_API_URL ?? '';

export async function jsonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = init?.body ? { 'Content-Type': 'application/json', ...(init.headers ?? {}) } : init?.headers;
  const response = await fetch(`${API}${path}`, { ...init, headers });
  if (!response.ok) throw new Error((await response.json()).error ?? response.statusText);
  return response.json();
}
