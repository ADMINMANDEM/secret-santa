"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";

/**
 * Falling snow on a single fixed canvas. One draw per frame instead of hundreds of animated DOM
 * nodes, so it stays cheap on phones. Everything random happens inside the effect, never during
 * render, which Cache Components forbids while prerendering.
 *
 * Respects prefers-reduced-motion (no snow, no toggle) and has an on/off toggle that remembers itself.
 */

const KEY = "santa-snow";
const listeners = new Set<() => void>();
const subscribeSetting = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
const readSetting = () => localStorage.getItem(KEY) !== "off";
function writeSetting(on: boolean) {
  localStorage.setItem(KEY, on ? "on" : "off");
  listeners.forEach((l) => l());
}

function useMedia(query: string, server: boolean) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => server,
  );
}

type Flake = { x: number; y: number; r: number; v: number; sway: number; phase: number; a: number };

export function Snow() {
  const enabled = useSyncExternalStore(subscribeSetting, readSetting, () => true);
  // Assume reduced motion until we know otherwise, so nothing flashes for people who opted out.
  const reduced = useMedia("(prefers-reduced-motion: reduce)", true);
  const canvas = useRef<HTMLCanvasElement>(null);

  // One switch for every festive effect (snow, lights, confetti). CSS and Confetti key off this attribute.
  useEffect(() => {
    document.documentElement.dataset.festive = enabled ? "on" : "off";
  }, [enabled]);

  useEffect(() => {
    const el = canvas.current;
    if (!enabled || reduced || !el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;

    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    let rgb = dark.matches ? "255,255,255" : "90,130,190"; // white vanishes on a light background
    const onScheme = () => (rgb = dark.matches ? "255,255,255" : "90,130,190");
    dark.addEventListener("change", onScheme);

    let w = 0;
    let h = 0;
    const flakes: Flake[] = [];
    const spawn = (anywhere: boolean): Flake => {
      const r = 0.8 + Math.random() * 2.4;
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : -r * 2,
        r,
        v: 18 + r * 14 + Math.random() * 10, // px per second; bigger flakes fall faster (they're "closer")
        sway: 8 + Math.random() * 18,
        phase: Math.random() * Math.PI * 2,
        a: 0.35 + Math.random() * 0.5,
      };
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.min(150, Math.max(45, Math.round((w * h) / 6000)));
      while (flakes.length < target) flakes.push(spawn(true));
      flakes.length = Math.min(flakes.length, target);
    };
    resize();
    window.addEventListener("resize", resize);

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      // Cap dt so a backgrounded tab doesn't teleport every flake when it wakes.
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.v * dt;
        f.phase += dt * 0.9;
        const x = f.x + Math.sin(f.phase) * f.sway;
        if (f.y - f.r > h) {
          flakes[i] = spawn(false);
          continue;
        }
        ctx.beginPath();
        ctx.fillStyle = `rgba(${rgb},${f.a})`;
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      dark.removeEventListener("change", onScheme);
    };
  }, [enabled, reduced]);

  if (reduced) return null;
  return (
    <>
      {enabled && <canvas ref={canvas} aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 h-full w-full" />}
      <button
        type="button"
        onClick={() => writeSetting(!enabled)}
        aria-pressed={enabled}
        aria-label={enabled ? "Turn festive effects off" : "Turn festive effects on"}
        title={enabled ? "Turn festive effects off" : "Turn festive effects on"}
        className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-50 flex size-11 items-center justify-center rounded-full border border-black/[.1] bg-white/80 text-xl shadow-sm backdrop-blur transition-opacity hover:opacity-100 dark:border-white/[.2] dark:bg-black/60 opacity-70"
      >
        {enabled ? "❄️" : "☃️"}
      </button>
    </>
  );
}
