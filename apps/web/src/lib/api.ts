import type { Surface } from "./types";
import { useClock } from "./store";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

interface Options {
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
  form?: FormData;
  signal?: AbortSignal;
}

async function send(surface: Surface, path: string, { method, body, form, signal }: Options) {
  const response = await fetch(`/api${path}`, {
    method: method ?? (body || form ? "POST" : "GET"),
    headers: {
      "X-Humsafar-Surface": surface,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
    credentials: "same-origin",
    signal,
  }).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "network", "No connection");
  });
  if (response.ok) return response;
  const problem = (await response.json().catch(() => null)) as {
    error?: { code: string; message: string; details?: Record<string, unknown> };
  } | null;
  // The dev proxy answers 500 with no body when the API is down.
  const fallback = response.status >= 500 ? "network" : "unknown";
  throw new ApiError(
    response.status,
    problem?.error?.code ?? fallback,
    problem?.error?.message ?? "Request failed",
    problem?.error?.details,
  );
}

export async function api<T>(surface: Surface, path: string, options: Options = {}): Promise<T> {
  const response = await send(surface, path, options);
  const data = (await response.json()) as T;
  // The business clock can be ahead of this device, so every response that carries it resets it.
  const now = (data as { now?: unknown } | null)?.now;
  if (typeof now === "string") useClock.getState().sync(now);
  return data;
}

/** Reads newline-delimited JSON as it arrives. */
export async function* stream<T>(surface: Surface, path: string, body: unknown, signal?: AbortSignal) {
  const response = await send(surface, path, { body, signal });
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) return;
  let pending = "";
  for (;;) {
    const { value, done } = await reader.read();
    pending += value ?? "";
    const lines = pending.split("\n");
    pending = done ? "" : (lines.pop() ?? "");
    for (const line of lines) if (line.trim()) yield JSON.parse(line) as T;
    if (done) return;
  }
}
