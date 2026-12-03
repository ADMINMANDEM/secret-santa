"use client";
import { useSyncExternalStore } from "react";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Thin fetch wrapper. Throws ApiError with the server's message. */
export async function api<T = Record<string, unknown>>(
  path: string,
  opts: { method?: string; body?: unknown; adminKey?: string } = {},
): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
    headers: {
      ...(opts.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(opts.adminKey ? { "x-admin-key": opts.adminKey } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? "Something went wrong");
  return data as T;
}

const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

/** The `k` value in the URL fragment. undefined during SSR/hydration, null if absent. */
export function useFragmentKey(): string | null | undefined {
  return useSyncExternalStore(
    subscribeHash,
    () => new URLSearchParams(window.location.hash.slice(1)).get("k"),
    () => undefined,
  );
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export function money(minor: number, currency: string) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(minor / 100);
}

export const when = (iso: string | Date) =>
  new Date(iso).toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short" });
