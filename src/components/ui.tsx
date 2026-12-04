"use client";
import Link from "next/link";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";

export function Page({ children, narrow = true }: { children: ReactNode; narrow?: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center bg-gradient-to-b from-red-50 via-zinc-50 to-emerald-50 font-sans dark:from-[#1c0709] dark:via-black dark:to-[#04160d]">
      <main className={`flex w-full ${narrow ? "max-w-xl" : "max-w-3xl"} flex-1 flex-col gap-6 px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-12 sm:gap-8 sm:px-6 sm:py-16`}>
        <Link href="/" className="text-sm font-medium uppercase tracking-widest text-red-700 dark:text-red-400">
          🎅 Secret Santa
        </Link>
        {children}
      </main>
    </div>
  );
}

export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <section
    className={`flex flex-col gap-4 rounded-2xl border border-black/[.08] bg-white p-4 sm:p-5 dark:border-white/[.145] dark:bg-zinc-950 ${className}`}
  >
    {children}
  </section>
);

export const H1 = ({ children }: { children: ReactNode }) => (
  <h1 className="break-words text-2xl font-semibold leading-tight tracking-tight text-zinc-950 sm:text-3xl dark:text-zinc-50">{children}</h1>
);
export const H2 = ({ children }: { children: ReactNode }) => (
  <h2 className="font-medium text-zinc-950 dark:text-zinc-50">{children}</h2>
);
export const Muted = ({ children }: { children: ReactNode }) => (
  <p className="break-words text-sm leading-6 text-zinc-600 dark:text-zinc-400">{children}</p>
);

export function Button({ variant = "primary", className = "", ...p }: ComponentProps<"button"> & { variant?: "primary" | "ghost" | "danger" }) {
  const base = "h-11 shrink-0 rounded-full px-5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const v = {
    primary: "bg-foreground text-background hover:opacity-90",
    ghost: "border border-black/[.12] hover:bg-black/[.04] dark:border-white/[.2] dark:hover:bg-white/[.06]",
    danger: "border border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950",
  }[variant];
  return <button {...p} className={`${base} ${v} ${className}`} />;
}

const inputCls =
  "w-full min-w-0 rounded-xl border border-black/[.12] bg-transparent px-3 py-2.5 text-base outline-none focus:border-red-500 sm:text-sm dark:border-white/[.2]";

export function Field({ label, hint, ...p }: ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-zinc-900 dark:text-zinc-100">
      {label}
      <input {...p} className={`${inputCls} h-12`} />
      {hint && <span className="text-xs font-normal text-zinc-500">{hint}</span>}
    </label>
  );
}

export function TextArea({ label, hint, ...p }: ComponentProps<"textarea"> & { label: string; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-zinc-900 dark:text-zinc-100">
      {label}
      <textarea rows={3} {...p} className={inputCls} />
      {hint && <span className="text-xs font-normal text-zinc-500">{hint}</span>}
    </label>
  );
}

export function Select({ label, children, ...p }: ComponentProps<"select"> & { label: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-zinc-900 dark:text-zinc-100">
      {label}
      <select {...p} className={`${inputCls} h-12`}>
        {children}
      </select>
    </label>
  );
}

export const ErrorNote = ({ children }: { children: ReactNode }) =>
  children ? (
    <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
      {children}
    </p>
  ) : null;

export function CopyArea({ value, rows = 10 }: { value: string; rows?: number }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard needs https; the text is select-on-focus as a fallback.
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <textarea
        readOnly
        value={value}
        rows={rows}
        onFocus={(e) => e.currentTarget.select()}
        className={`${inputCls} font-mono text-xs leading-5`}
      />
      <Button type="button" onClick={copy}>
        {copied ? "Copied ✓" : "Copy prompt"}
      </Button>
    </div>
  );
}

export function CopyBox({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard needs https; the field is select-on-focus as a fallback.
    }
  }
  return (
    <div className="flex items-center gap-2">
      <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} className={`${inputCls} font-mono text-xs`} />
      <Button type="button" variant="ghost" onClick={copy} className="w-20">
        {copied ? "Copied ✓" : "Copy"}
      </Button>
    </div>
  );
}
