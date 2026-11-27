import React, { useEffect, useRef } from 'react';

const TEAL_COLORS = ['#0f766e', '#0d9488', '#14b8a6', '#5eead4', '#ccfbf1'];
const RAMP = '.:=+*xX0S8#@';
const CELL_SIZE = 16;
const GLYPH_OPACITY = 0.92;
const SCRAMBLE_RADIUS = 0.06;

interface ClickWave {
  x: number;
  y: number;
  startTime: number;
}

export const AsciiHorizon: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let cachedGrad: CanvasGradient | null = null;

    const mouse = { x: -9999, y: -9999, smoothX: -9999, smoothY: -9999, strength: 0, active: false };
    const waves: ClickWave[] = [];

    const resize = () => {
      const parent = canvas.parentElement;
      width = parent ? parent.clientWidth : window.innerWidth;
      height = parent ? parent.clientHeight : window.innerHeight;
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      cols = Math.ceil(width / CELL_SIZE);
      rows = Math.ceil(height / CELL_SIZE);

      // Soft bottom Aurora Teal/Cyan dome glow
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 1.02,
        width * 0.04,
        width * 0.5,
        height * 0.96,
        Math.max(width * 0.56, height * 0.54)
      );
      grad.addColorStop(0, 'rgba(45, 212, 191, 0.65)');
      grad.addColorStop(0.35, 'rgba(20, 184, 166, 0.40)');
      grad.addColorStop(0.68, 'rgba(15, 118, 110, 0.20)');
      grad.addColorStop(1, 'rgba(7, 10, 11, 0)');
      cachedGrad = grad;
    };

    resize();
    window.addEventListener('resize', resize);

    const onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
      mouse.active = true;
    };

    const onMouseLeave = () => {
      mouse.active = false;
    };

    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      waves.push({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        startTime: performance.now(),
      });
      if (waves.length > 5) waves.shift();
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mouseleave', onMouseLeave);
    window.addEventListener('click', onClick);

    let rafId = 0;
    const render = (now: number) => {
      if (document.hidden) {
        rafId = window.requestAnimationFrame(render);
        return;
      }
      const t = now * 0.001;
      ctx.clearRect(0, 0, width, height);

      if (mouse.active) {
        if (mouse.smoothX < -1000) {
          mouse.smoothX = mouse.x;
          mouse.smoothY = mouse.y;
        } else {
          mouse.smoothX += (mouse.x - mouse.smoothX) * 0.14;
          mouse.smoothY += (mouse.y - mouse.smoothY) * 0.14;
        }
        mouse.strength += (1 - mouse.strength) * 0.12;
      } else {
        mouse.strength += (0 - mouse.strength) * 0.07;
      }

      if (cachedGrad) {
        ctx.fillStyle = cachedGrad;
        ctx.fillRect(0, 0, width, height);
      }

      ctx.font = `600 ${Math.round(CELL_SIZE * 0.72)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const scramblePx = Math.max(width, height) * SCRAMBLE_RADIUS;
      const scrambleSq = scramblePx * scramblePx;

      while (waves.length > 0 && now - waves[0].startTime > 1500) {
        waves.shift();
      }

      const hasActiveInput = waves.length > 0 || mouse.strength > 0.01;
      const startRow = hasActiveInput ? 0 : Math.max(0, Math.floor(rows * 0.34));

      for (let r = startRow; r < rows; r++) {
        const y = r * CELL_SIZE + CELL_SIZE * 0.5;
        const yNorm = y / Math.max(1, height);

        for (let c = 0; c < cols; c++) {
          const x = c * CELL_SIZE + CELL_SIZE * 0.5;
          const xNorm = (x / Math.max(1, width)) * 2 - 1;

          // Smooth rising dome + flowing aurora waves scrolling upward
          const dome = Math.max(0, 1 - xNorm * xNorm * 0.82);
          const wave1 = Math.sin(xNorm * 3.4 + t * 0.9 + yNorm * 4.2) * 0.055;
          const wave2 = Math.cos(xNorm * 6.2 - t * 1.2 + yNorm * 7.5) * 0.035;
          const threshold = 0.78 - dome * 0.28 + wave1 + wave2;
          const riseMask = Math.max(0, (yNorm - threshold) * 2.4);

          let waveBoost = 0;
          for (let wi = 0; wi < waves.length; wi++) {
            const w = waves[wi];
            const age = (now - w.startTime) * 0.001;
            const radius = age * 580;
            const dist = Math.hypot(x - w.x, y - w.y);
            const ring = Math.exp(-Math.pow((dist - radius) / 56, 2));
            const fade = Math.max(0, 1 - age / 1.5);
            waveBoost += ring * fade * 1.0;
          }

          let mouseBoost = 0;
          if (mouse.strength > 0.01) {
            const dx = x - mouse.smoothX;
            const dy = y - mouse.smoothY;
            const dSq = dx * dx + dy * dy;
            if (dSq < scrambleSq) {
              mouseBoost = (1 - Math.sqrt(dSq) / scramblePx) * mouse.strength;
            }
          }

          // Smooth internal shimmer wave so characters flow organically (only on dome or active interaction)
          const flowRipple =
            riseMask > 0.01
              ? 0.08 * Math.sin(yNorm * 16 - t * 2.2 + xNorm * 4.5)
              : 0;
          const totalEnergy = Math.min(1, Math.max(0, riseMask + flowRipple + waveBoost + mouseBoost * 0.75));
          if (totalEnergy <= 0.05) continue;

          const rampIdx = Math.min(
            RAMP.length - 1,
            Math.max(0, Math.floor(totalEnergy * (RAMP.length - 0.01)))
          );
          const ch =
            mouseBoost > 0.25
              ? RAMP[Math.floor((rampIdx + t * 10) % RAMP.length)]
              : RAMP[rampIdx];

          const colorIdx = Math.min(
            TEAL_COLORS.length - 1,
            Math.floor(totalEnergy * (TEAL_COLORS.length - 0.01))
          );

          ctx.globalAlpha = Math.min(1, totalEnergy * GLYPH_OPACITY);
          ctx.fillStyle = TEAL_COLORS[colorIdx];
          ctx.fillText(ch, x, y);
        }
      }

      ctx.globalAlpha = 1;
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseleave', onMouseLeave);
      window.removeEventListener('click', onClick);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full select-none"
    />
  );
};
