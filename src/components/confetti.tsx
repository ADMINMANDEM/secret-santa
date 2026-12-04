"use client";
import { useEffect, useRef } from "react";

const COLOURS = ["#ff4d4d", "#ffd24d", "#3ddc84", "#4da3ff", "#ff7ad9", "#ffffff"];

type Piece = { x: number; y: number; vx: number; vy: number; w: number; h: number; rot: number; vr: number; c: string; life: number };

/**
 * One-shot confetti on a fixed canvas. Fires when `fire` becomes true and again whenever `burst`
 * changes (the "again" button). Skipped entirely for reduced-motion users. Randomness only ever
 * runs inside the effect, never during render.
 */
export function Confetti({ fire, burst = 0 }: { fire: boolean; burst?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!fire || !el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (document.documentElement.dataset.festive === "off") return;
    const ctx = el.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Two cannons from the bottom corners plus a burst from the middle.
    const pieces: Piece[] = [];
    const shoot = (x: number, angle: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const a = angle + (Math.random() - 0.5) * 0.9;
        const speed = 500 + Math.random() * 650;
        pieces.push({
          x, y: h + 10,
          vx: Math.cos(a) * speed, vy: -Math.sin(a) * speed,
          w: 6 + Math.random() * 6, h: 4 + Math.random() * 5,
          rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 14,
          c: COLOURS[Math.floor(Math.random() * COLOURS.length)],
          life: 3.2 + Math.random() * 1.4,
        });
      }
    };
    const n = w < 600 ? 55 : 90;
    shoot(0, Math.PI / 3, n);
    shoot(w, (2 * Math.PI) / 3, n);
    shoot(w / 2, Math.PI / 2, Math.round(n * 0.7));

    let raf = 0;
    let last = performance.now();
    let age = 0;
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      age += dt;
      ctx.clearRect(0, 0, w, h);
      let alive = 0;
      for (const p of pieces) {
        if (age > p.life || p.y > h + 40) continue;
        alive++;
        p.vy += 1100 * dt; // gravity
        p.vx *= 1 - 1.3 * dt; // air drag
        p.vy *= 1 - 0.35 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.min(1, (p.life - age) * 1.5);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (alive > 0) raf = requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, w, h);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, w, h);
    };
  }, [fire, burst]);

  if (!fire) return null;
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 h-full w-full" />;
}
