"use client";

import React, { useEffect, useRef } from "react";
import { useDeviceProfile } from "@/lib/device";
import {
  THEME_CHANGE_EVENT,
  getEffectiveParticleThemeId,
  getThemeDefinition,
  resolveParticleChoice,
  resolveThemeId,
  type ThemeId,
} from "@/lib/themes";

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

const SPRITE_SIZE = 32;

function buildParticleSprite(themeId: ThemeId): HTMLCanvasElement {
  const def = getThemeDefinition(themeId);
  const sprite = document.createElement("canvas");
  sprite.width = SPRITE_SIZE;
  sprite.height = SPRITE_SIZE;
  const sCtx = sprite.getContext("2d");
  if (sCtx) {
    const half = SPRITE_SIZE / 2;
    const g = sCtx.createRadialGradient(half, half, 0, half, half, half);
    g.addColorStop(0, def.particleStops[0]);
    g.addColorStop(0.28, def.particleStops[1]);
    g.addColorStop(0.62, def.particleStops[2]);
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    sCtx.fillStyle = g;
    sCtx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  }
  return sprite;
}

function readActiveParticleThemeId(): ThemeId | null {
  const root = document.documentElement;
  const themeId = resolveThemeId(root.dataset.theme);
  const choice = resolveParticleChoice(root.dataset.particle);
  return getEffectiveParticleThemeId(themeId, choice);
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
    const ctx =
      canvas.getContext("2d", { alpha: true, desynchronized: true }) ??
      canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const spriteCache = new Map<ThemeId, HTMLCanvasElement>();
    const getSprite = (id: ThemeId) => {
      let cached = spriteCache.get(id);
      if (!cached) {
        cached = buildParticleSprite(id);
        spriteCache.set(id, cached);
      }
      return cached;
    };

    let activeParticleTheme: ThemeId | null = readActiveParticleThemeId();
    let sprite: HTMLCanvasElement | null = activeParticleTheme
      ? getSprite(activeParticleTheme)
      : null;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = 1;

    const isMobileViewport = () =>
      isPhoneRef.current || window.innerWidth < 768;

    function resize(force = false) {
      if (!canvas || !ctx) return;
      const nextWidth = window.innerWidth;
      const nextHeight = window.innerHeight;
      const mobileNow = isMobileViewport();
      // Ignore small mobile browser toolbar height jumps so scrolling never clears/reallocates the canvas
      if (
        !force &&
        mobileNow &&
        nextWidth === width &&
        Math.abs(nextHeight - height) < 160
      ) {
        return;
      }
      width = nextWidth;
      height = nextHeight;
      // Keep DPR at 1 on phones (cuts GPU pixel fill-rate 4x–9x with identical soft glow look)
      dpr = mobileNow ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize(true);

    const count = isMobileViewport()
      ? Math.min(28, Math.max(18, Math.floor((width * height) / 16000)))
      : Math.min(76, Math.max(40, Math.floor((width * height) / 19500)));

    const particles: Particle[] = Array.from({ length: count }, () => {
      const bvx = (Math.random() - 0.5) * 0.36;
      const bvy = (Math.random() - 0.5) * 0.36;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: bvx,
        vy: bvy,
        baseVx: bvx,
        baseVy: bvy,
        radius: 1.4 + Math.random() * 2.0,
        alpha: 0.34 + Math.random() * 0.56,
      };
    });

    const pointer = {
      x: -9999,
      y: -9999,
      active: false,
      burstUntil: 0,
    };

    function activateAt(x: number, y: number, burst = false) {
      pointer.x = x;
      pointer.y = y;
      pointer.active = true;
      if (burst) {
        pointer.burstUntil = performance.now() + 180;
      }
    }

    function onPointerMove(e: PointerEvent) {
      activateAt(e.clientX, e.clientY, false);
    }

    function onPointerDown(e: PointerEvent) {
      activateAt(e.clientX, e.clientY, true);
    }

    function onPointerReset() {
      pointer.active = false;
    }

    // Native passive touch listeners keep scrolling buttery on iOS Safari while scattering particles immediately
    function onTouchStart(e: TouchEvent) {
      const t = e.touches[0];
      if (t) activateAt(t.clientX, t.clientY, true);
    }

    function onTouchMove(e: TouchEvent) {
      const t = e.touches[0];
      if (t) activateAt(t.clientX, t.clientY, false);
    }

    let rafId = 0;
    let lastTime = performance.now();
    let isHidden = document.hidden;

    function stopLoop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function startLoop() {
      if (rafId || isHidden || !sprite) return;
      lastTime = performance.now();
      rafId = requestAnimationFrame(draw);
    }

    function renderStaticFrame() {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      if (!sprite) return;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const drawSize = p.radius * 5.0;
        const half = drawSize * 0.5;
        ctx.globalAlpha = p.alpha;
        ctx.drawImage(sprite, (p.x - half) | 0, (p.y - half) | 0, drawSize, drawSize);
      }
      ctx.globalAlpha = 1;
    }

    function syncTheme() {
      const next = readActiveParticleThemeId();
      if (next === activeParticleTheme) return;
      activeParticleTheme = next;
      sprite = next ? getSprite(next) : null;
      if (!sprite) {
        stopLoop();
        ctx?.clearRect(0, 0, width, height);
      } else if (prefersReduced) {
        renderStaticFrame();
      } else {
        startLoop();
      }
    }

    function onVisibilityChange() {
      isHidden = document.hidden;
      if (isHidden) {
        stopLoop();
      } else if (sprite && !prefersReduced) {
        startLoop();
      }
    }

    function draw(now: number) {
      rafId = 0;
      if (!ctx || !sprite || isHidden) return;

      const dtScale = Math.min((now - lastTime) / 16.67, 2.2);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);
      const isBurst = now < pointer.burstUntil;
      const isInteracting = pointer.active || isBurst;
      const repelRadius = isMobileViewport() ? 120 : 155;
      const repelRadiusSq = repelRadius * repelRadius;
      const impulse = (isBurst ? 2.6 : 1.75) * dtScale;
      const relax = 1 - Math.pow(0.93, dtScale);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (isInteracting) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < repelRadiusSq && distSq > 0.01) {
            const dist = Math.sqrt(distSq);
            const force = ((repelRadius - dist) / repelRadius) * impulse;
            p.vx += (dx / dist) * force;
            p.vy += (dy / dist) * force;
          }
        }

        p.vx += (p.baseVx - p.vx) * relax;
        p.vy += (p.baseVy - p.vy) * relax;

        p.x += p.vx * dtScale;
        p.y += p.vy * dtScale;

        if (p.x < -12) p.x = width + 12;
        else if (p.x > width + 12) p.x = -12;
        if (p.y < -12) p.y = height + 12;
        else if (p.y > height + 12) p.y = -12;

        const drawSize = p.radius * 5.0;
        const half = drawSize * 0.5;
        ctx.globalAlpha = p.alpha;
        ctx.drawImage(sprite, (p.x - half) | 0, (p.y - half) | 0, drawSize, drawSize);
      }
      ctx.globalAlpha = 1;

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    }

    const handleResize = () => resize(false);
    window.addEventListener("resize", handleResize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerReset, { passive: true });
    window.addEventListener("pointercancel", onPointerReset, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onPointerReset, { passive: true });
    window.addEventListener("touchcancel", onPointerReset, { passive: true });
    document.addEventListener("pointerleave", onPointerReset);
    window.addEventListener("blur", onPointerReset);
    window.addEventListener(THEME_CHANGE_EVENT, syncTheme);
    document.addEventListener("visibilitychange", onVisibilityChange);

    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-particle"],
    });

    if (sprite) {
      if (prefersReduced) {
        renderStaticFrame();
      } else {
        startLoop();
      }
    }

    return () => {
      stopLoop();
      observer.disconnect();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerReset);
      window.removeEventListener("pointercancel", onPointerReset);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onPointerReset);
      window.removeEventListener("touchcancel", onPointerReset);
      document.removeEventListener("pointerleave", onPointerReset);
      window.removeEventListener("blur", onPointerReset);
      window.removeEventListener(THEME_CHANGE_EVENT, syncTheme);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none [contain:strict] [will-change:transform] [transform:translate3d(0,0,0)]"
    />
  );
}
