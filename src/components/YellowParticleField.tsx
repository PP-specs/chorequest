"use client";

import React, { useEffect, useRef } from "react";
import { useDeviceProfile } from "@/lib/device";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseVx: number;
  baseVy: number;
  radius: number;
  alpha: number;
}

export default function YellowParticleField() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { isPhone } = useDeviceProfile();
  const isPhoneRef = useRef(isPhone);

  useEffect(() => {
    isPhoneRef.current = isPhone;
  }, [isPhone]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    // Pre-render one glowing yellow sprite offscreen to avoid per-frame gradient allocations
    const spriteSize = 32;
    const sprite = document.createElement("canvas");
    sprite.width = spriteSize;
    sprite.height = spriteSize;
    const sCtx = sprite.getContext("2d");
    if (sCtx) {
      const half = spriteSize / 2;
      const g = sCtx.createRadialGradient(half, half, 0, half, half, half);
      g.addColorStop(0, "rgba(254, 249, 195, 1)");
      g.addColorStop(0.28, "rgba(250, 204, 21, 0.85)");
      g.addColorStop(0.6, "rgba(234, 179, 8, 0.28)");
      g.addColorStop(1, "rgba(234, 179, 8, 0)");
      sCtx.fillStyle = g;
      sCtx.fillRect(0, 0, spriteSize, spriteSize);
    }

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize(force = false) {
      if (!canvas || !ctx) return;
      const nextWidth = window.innerWidth;
      const nextHeight = window.innerHeight;
      // Ignore slight vertical viewport changes from mobile Safari toolbar show/hide
      // so scrolling doesn't clear and reallocate the canvas buffer mid-frame.
      if (
        !force &&
        isPhoneRef.current &&
        nextWidth === width &&
        Math.abs(nextHeight - height) < 160
      ) {
        return;
      }
      width = nextWidth;
      height = nextHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize(true);

    const count = isPhoneRef.current
      ? Math.min(36, Math.max(22, Math.floor((width * height) / 14000)))
      : Math.min(90, Math.max(40, Math.floor((width * height) / 18000)));
    const particles: Particle[] = Array.from({ length: count }, () => {
      const bvx = (Math.random() - 0.5) * 0.34;
      const bvy = (Math.random() - 0.5) * 0.34;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: bvx,
        vy: bvy,
        baseVx: bvx,
        baseVy: bvy,
        radius: 1.3 + Math.random() * 2.0,
        alpha: 0.32 + Math.random() * 0.55,
      };
    });

    const mouse = { x: -9999, y: -9999, active: false };

    function onPointerMove(e: PointerEvent) {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.active = true;
    }

    function onPointerReset() {
      mouse.active = false;
    }

    const handleResize = () => resize(false);
    window.addEventListener("resize", handleResize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerReset, { passive: true });
    window.addEventListener("pointercancel", onPointerReset, { passive: true });
    document.addEventListener("pointerleave", onPointerReset);
    window.addEventListener("blur", onPointerReset);

    let rafId = 0;
    let lastTime = performance.now();
    let lastPaint = 0;

    function draw(now: number) {
      if (!ctx) return;
      if (!prefersReduced && isPhoneRef.current && now - lastPaint < 32) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      lastPaint = now;
      const dtScale = Math.min((now - lastTime) / 16.67, 2.5);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);
      const repelRadius = isPhoneRef.current ? 105 : 145;

      for (const p of particles) {
        if (!prefersReduced) {
          if (mouse.active) {
            const dx = p.x - mouse.x;
            const dy = p.y - mouse.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < repelRadius * repelRadius && distSq > 0.01) {
              const dist = Math.sqrt(distSq);
              const force = ((repelRadius - dist) / repelRadius) * 1.15 * dtScale;
              p.vx += (dx / dist) * force;
              p.vy += (dy / dist) * force;
            }
          }

          const relax = 1 - Math.pow(0.965, dtScale);
          p.vx += (p.baseVx - p.vx) * relax;
          p.vy += (p.baseVy - p.vy) * relax;

          p.x += p.vx * dtScale;
          p.y += p.vy * dtScale;

          if (p.x < -14) p.x = width + 14;
          if (p.x > width + 14) p.x = -14;
          if (p.y < -14) p.y = height + 14;
          if (p.y > height + 14) p.y = -14;
        }

        const drawSize = p.radius * 6.5;
        ctx.globalAlpha = p.alpha;
        ctx.drawImage(
          sprite,
          p.x - drawSize / 2,
          p.y - drawSize / 2,
          drawSize,
          drawSize
        );
      }
      ctx.globalAlpha = 1;

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    }

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerReset);
      window.removeEventListener("pointercancel", onPointerReset);
      document.removeEventListener("pointerleave", onPointerReset);
      window.removeEventListener("blur", onPointerReset);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none [transform:translate3d(0,0,0)]"
    />
  );
}
