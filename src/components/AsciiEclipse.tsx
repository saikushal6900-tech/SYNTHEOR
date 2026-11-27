import React, { useEffect, useRef } from 'react';

const CORONA_COLORS = ['#7c2d12', '#d97706', '#f59e0b', '#fef3c7'];
const BINARY_CHARS = '01';
const CELL_SIZE = 15;
const DENSITY = 0.8;
const GLYPH_OPACITY = 0.85;
const GRADIENT_OPACITY = 0.9;
const FLOW = 0.5;
const FLICKER = 0.2;
const SCRAMBLE_RADIUS = 0.06;

interface ClickWave {
  x: number;
  y: number;
  startTime: number;
}

export const AsciiEclipse: React.FC = () => {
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
    let gridChars: number[] = [];
    let gridSeeds: number[] = [];

    const mouse = { x: -9999, y: -9999, smoothX: -9999, smoothY: -9999, strength: 0, active: false };
    const waves: ClickWave[] = [];

    const resize = () => {
      const parent = canvas.parentElement;
      width = parent ? parent.clientWidth : window.innerWidth;
      height = parent ? parent.clientHeight : window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      cols = Math.ceil(width / CELL_SIZE);
      rows = Math.ceil(height / CELL_SIZE);
      const total = cols * rows;
      gridChars = new Array(total).fill(0).map(() => (Math.random() > 0.5 ? 1 : 0));
      gridSeeds = new Array(total).fill(0).map(() => Math.random());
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
      if (waves.length > 6) waves.shift();
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mouseleave', onMouseLeave);
    window.addEventListener('click', onClick);

    let rafId = 0;
    const render = (now: number) => {
      const t = now * 0.001;
      ctx.clearRect(0, 0, width, height);

      if (mouse.active) {
        if (mouse.smoothX < -1000) {
          mouse.smoothX = mouse.x;
          mouse.smoothY = mouse.y;
        } else {
          mouse.smoothX += (mouse.x - mouse.smoothX) * 0.16;
          mouse.smoothY += (mouse.y - mouse.smoothY) * 0.16;
        }
        mouse.strength += (1 - mouse.strength) * 0.14;
      } else {
        mouse.strength += (0 - mouse.strength) * 0.08;
      }

      const cx = width * 0.5;
      const cy = height * 0.5;
      const baseDim = Math.min(width, height);
      const innerR = baseDim * 0.21;
      const outerR = baseDim * 0.44;

      // Corona ambient radial glow around the eclipse ring
      const grad = ctx.createRadialGradient(cx, cy, innerR * 0.85, cx, cy, outerR * 1.15);
      grad.addColorStop(0, 'rgba(9, 9, 11, 0)');
      grad.addColorStop(0.22, `rgba(254, 243, 199, ${0.22 * GRADIENT_OPACITY})`);
      grad.addColorStop(0.36, `rgba(245, 158, 11, ${0.38 * GRADIENT_OPACITY})`);
      grad.addColorStop(0.65, `rgba(124, 45, 18, ${0.2 * GRADIENT_OPACITY})`);
      grad.addColorStop(1, 'rgba(9, 9, 11, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      ctx.font = `600 ${Math.round(CELL_SIZE * 0.72)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const scramblePx = Math.max(width, height) * SCRAMBLE_RADIUS;

      while (waves.length > 0 && now - waves[0].startTime > 1600) {
        waves.shift();
      }

      for (let r = 0; r < rows; r++) {
        const y = r * CELL_SIZE + CELL_SIZE * 0.5;
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          if (gridSeeds[idx] > DENSITY) continue;

          const x = c * CELL_SIZE + CELL_SIZE * 0.5;
          const dx = x - cx;
          const dy = y - cy;
          const dist = Math.hypot(dx, dy);

          // Dark eclipse core
          if (dist < innerR * 0.96) continue;

          // Organic corona ring falloff outside innerR
          const angle = Math.atan2(dy, dx);
          const flowAngle = Math.sin(angle * 5 + t * 1.4 * FLOW) * 0.04 + Math.cos(angle * 3 - t * FLOW) * 0.03;
          const normDist = (dist - innerR) / Math.max(1, outerR - innerR) + flowAngle;

          let coronaMask = 0;
          if (normDist >= -0.05 && normDist <= 1.1) {
            // Brightest right at the eclipse rim (normDist ~ 0), fading outward
            const rimDist = Math.max(0, normDist);
            coronaMask = Math.exp(-rimDist * 2.9);
          }

          // Click wave
          let waveBoost = 0;
          for (const w of waves) {
            const age = (now - w.startTime) * 0.001;
            const radius = age * 520;
            const wDist = Math.hypot(x - w.x, y - w.y);
            const ring = Math.exp(-Math.pow((wDist - radius) / 42, 2));
            const fade = Math.max(0, 1 - age / 1.6);
            waveBoost += ring * fade * 0.85;
          }

          // Mouse interaction
          let mouseBoost = 0;
          if (mouse.strength > 0.01) {
            const mDist = Math.hypot(x - mouse.smoothX, y - mouse.smoothY);
            if (mDist < scramblePx) {
              mouseBoost = (1 - mDist / scramblePx) * mouse.strength;
              if (Math.random() < 0.4 * mouseBoost) {
                gridChars[idx] = gridChars[idx] === 0 ? 1 : 0;
              }
            }
          }

          const totalEnergy = Math.min(1, coronaMask + waveBoost + mouseBoost * 0.8);
          if (totalEnergy <= 0.04) continue;

          const flickerVal =
            1 - FLICKER * 0.5 * (0.5 + 0.5 * Math.sin(t * 7 + gridSeeds[idx] * 40));

          if (Math.random() < 0.008 * FLOW) {
            gridChars[idx] = gridChars[idx] === 0 ? 1 : 0;
          }

          const colorIdx = Math.min(
            CORONA_COLORS.length - 1,
            Math.floor(totalEnergy * (CORONA_COLORS.length - 0.01))
          );

          ctx.globalAlpha = Math.min(1, totalEnergy * GLYPH_OPACITY * flickerVal);
          ctx.fillStyle = CORONA_COLORS[colorIdx];
          ctx.shadowColor = '#f59e0b';
          ctx.shadowBlur = totalEnergy > 0.65 || mouseBoost > 0.15 ? 10 : 3;
          ctx.fillText(BINARY_CHARS[gridChars[idx]], x, y);
        }
      }

      // Crisp dark eclipse disk in the center for clean contrast
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 18;
      ctx.shadowColor = 'rgba(245, 158, 11, 0.45)';
      ctx.beginPath();
      ctx.arc(cx, cy, innerR * 0.96, 0, Math.PI * 2);
      ctx.fillStyle = '#09090b';
      ctx.fill();

      ctx.shadowBlur = 0;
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
