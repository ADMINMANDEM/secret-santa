import { getDb } from "@/db";
import { openRevealPart, sealRevealPart } from "@/lib/timelock";
import { createMailer, createSenderMailer } from "./mail";
import { ServiceError, type Deps } from "./service";

function appUrl(): string {
  const url = process.env.APP_URL;
  // Every emailed link is built from this. A localhost fallback in production would mail dead links.
  if (!url && process.env.NODE_ENV === "production") throw new Error("APP_URL is not set");
  return (url ?? "http://localhost:3000").replace(/\/$/, "");
}

export function getDeps(): Deps {
  return {
    db: getDb(),
    appUrl: appUrl(),
    now: () => new Date(),
    sealPart: (refs, at) => sealRevealPart(refs, at),
    openPart: (ct) => openRevealPart(ct),
    mailer: createMailer(),
    makeSenderMailer: (s) => createSenderMailer(s),
  };
}

/** JSON body, capped. Never logged: bodies on edge/idea routes are capabilities. */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const raw = await req.text();
  if (raw.length > 20_000) throw new ServiceError(413, "Request too large");
  try {
    const v = JSON.parse(raw || "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {}
  throw new ServiceError(400, "Invalid JSON");
}

export const adminKey = (req: Request) => req.headers.get("x-admin-key");

/** Wraps a handler: ServiceErrors become clean JSON, anything else becomes an opaque 500. */
export async function respond(fn: () => Promise<unknown>): Promise<Response> {
  try {
    const out = await fn();
    return Response.json(out ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ServiceError) return Response.json({ error: e.message }, { status: e.status });
    // Log the type and pg error code only. Driver messages embed query parameters.
    const code = (e as { code?: string })?.code;
    console.error("[api] unhandled", e instanceof Error ? e.constructor.name : typeof e, code ?? "");
    return Response.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export type Ctx<P extends string> = { params: Promise<Record<P, string>> };
