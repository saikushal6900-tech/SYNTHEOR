import React, { useEffect, useRef } from 'react';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const FIRST_COLOR = '#5227FF';
const SECOND_COLOR = '#FF9FFC';
const BG_COLOR = '#0A0A0A';
const STREAMS = 6;
const CURVE = 1.1;
const SPEED = 3.0;
const SCRAMBLE_RADIUS = 0.08;

export const AsciiFunnel: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;

    // 3 tight rows of glyphs along the center beam + outer curved streams
    const centerCols = 96;
    const centerRows = 3;
    const centerGrid: number[][] = Array.from({ length: centerRows }, () =>
      Array.from({ length: centerCols }, () => Math.floor(Math.random() * LETTERS.length))
    );

    const streamGlyphCount = 72;
    const streamGlyphs: number[][] = Array.from({ length: STREAMS * 2 }, () =>
      Array.from({ length: streamGlyphCount }, () => Math.floor(Math.random() * LETTERS.length))
    );

    const mouse = { x: -9999, y: -9999, smoothX: -9999, smoothY: -9999, strength: 0, active: false };

    const resize = () => {
      const parent = canvas.parentElement;
      width = parent ? parent.clientWidth : window.innerWidth;
      height = parent ? parent.clientHeight : window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mouseleave', onMouseLeave);

    let rafId = 0;
    const render = (now: number) => {
      if (document.hidden) {
        rafId = window.requestAnimationFrame(render);
        return;
      }
      const t = now * 0.001 * SPEED * 0.35;

      // Solid #0A0A0A background
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      ctx.fillStyle = BG_COLOR;
      ctx.fillRect(0, 0, width, height);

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
        mouse.strength += (0 - mouse.strength) * 0.08;
      }

      const cx = width * 0.5;
      const cy = height * 0.5;
      const scramblePx = Math.max(width, height) * SCRAMBLE_RADIUS;

      // Use additive blending for crisp glowing funnel rays
      ctx.globalCompositeOperation = 'lighter';

      const drawFunnelSide = (dir: -1 | 1) => {
        for (let s = 0; s < STREAMS; s++) {
          const frac = (s + 0.5) / STREAMS;
          // Spread exponentially so outer rays sweep up/down cleanly while center stays dark
          const spreadY = height * (0.08 + Math.pow(frac, 1.45) * 0.72);
          const isOuterGlow = s === 3 || s === 4;
          const isMagenta = s >= 3;
          const strokeCol = isMagenta ? SECOND_COLOR : FIRST_COLOR;

          for (const sign of [-1, 1] as const) {
            ctx.beginPath();
            const steps = 40;
            for (let i = 0; i <= steps; i++) {
              const u = i / steps;
              // Funnel starts pinching near the center band and flares out toward edges
              const x = cx + dir * (u * width * 0.52);
              const curveY = Math.pow(u, 1.55 * CURVE) * spreadY;
              const y = cy + sign * curveY;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }

            // Outer bloom stroke
            ctx.strokeStyle = strokeCol;
            ctx.globalAlpha = isOuterGlow ? 0.55 : 0.28;
            ctx.lineWidth = isOuterGlow ? 3.5 : 1.3;
            ctx.shadowColor = strokeCol;
            ctx.shadowBlur = isOuterGlow ? 22 : 10;
            ctx.stroke();

            // Crisp white-hot core on the main glowing rays
            if (isOuterGlow) {
              ctx.strokeStyle = '#f5d0fe';
              ctx.globalAlpha = 0.65;
              ctx.lineWidth = 1.1;
              ctx.shadowBlur = 8;
              ctx.stroke();
            }
          }
        }
      };

      drawFunnelSide(-1);
      drawFunnelSide(1);

      // Dense letter streams hugging the outer funnel curves (no per-glyph shadowBlur for 60fps)
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowBlur = 0;
      const scrambleSq = scramblePx * scramblePx;

      for (let s = 2; s < STREAMS; s++) {
        const frac = (s + 0.5) / STREAMS;
        const spreadY = height * (0.08 + Math.pow(frac, 1.45) * 0.72);
        const topArr = streamGlyphs[s];
        const botArr = streamGlyphs[s + STREAMS];
        ctx.fillStyle = s >= 4 ? SECOND_COLOR : '#a78bfa';

        for (let i = 0; i < streamGlyphCount; i++) {
          const rawU = ((i / streamGlyphCount) + (t * 0.12) % 1) % 1;
          if (rawU < 0.14) continue; // keep center clean
          const dir: -1 | 1 = i % 2 === 0 ? -1 : 1;
          const x = cx + dir * rawU * (width * 0.51);
          const curveY = Math.pow(rawU, 1.55 * CURVE) * spreadY;

          if (Math.random() < 0.015) {
            topArr[i] = Math.floor(Math.random() * LETTERS.length);
            botArr[i] = Math.floor(Math.random() * LETTERS.length);
          }

          const fadeEdge = Math.sin(rawU * Math.PI);
          for (const rowOffset of [-7, 0, 7]) {
            const yTop = cy - curveY + rowOffset;
            const yBot = cy + curveY + rowOffset;

            let boostTop = 0;
            let boostBot = 0;
            if (mouse.strength > 0.01) {
              const dxt = x - mouse.smoothX;
              const dyt = yTop - mouse.smoothY;
              const dtSq = dxt * dxt + dyt * dyt;
              if (dtSq < scrambleSq) {
                boostTop = (1 - Math.sqrt(dtSq) / scramblePx) * mouse.strength;
                if (Math.random() < 0.4 * boostTop) topArr[i] = Math.floor(Math.random() * LETTERS.length);
              }
              const dyb = yBot - mouse.smoothY;
              const dbSq = dxt * dxt + dyb * dyb;
              if (dbSq < scrambleSq) {
                boostBot = (1 - Math.sqrt(dbSq) / scramblePx) * mouse.strength;
                if (Math.random() < 0.4 * boostBot) botArr[i] = Math.floor(Math.random() * LETTERS.length);
              }
            }

            ctx.globalAlpha = Math.min(0.9, fadeEdge * 0.42 + boostTop * 0.6);
            ctx.fillText(LETTERS[topArr[i]], x, yTop);

            ctx.globalAlpha = Math.min(0.9, fadeEdge * 0.42 + boostBot * 0.6);
            ctx.fillText(LETTERS[botArr[i]], x, yBot);
          }
        }
      }

      // Center horizontal beam: electric indigo -> cyan-white core -> warm flare on far right
      const beamAura = ctx.createLinearGradient(0, cy, width, cy);
      beamAura.addColorStop(0, 'rgba(82, 39, 255, 0.15)');
      beamAura.addColorStop(0.3, 'rgba(99, 102, 241, 0.75)');
      beamAura.addColorStop(0.5, 'rgba(147, 197, 253, 0.95)');
      beamAura.addColorStop(0.75, 'rgba(255, 159, 252, 0.85)');
      beamAura.addColorStop(0.92, 'rgba(255, 190, 130, 0.95)');
      beamAura.addColorStop(1, 'rgba(255, 245, 230, 1)');

      ctx.strokeStyle = beamAura;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 4;
      ctx.shadowColor = '#818cf8';
      ctx.shadowBlur = 20;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(width, cy);
      ctx.stroke();

      // Razor-sharp white-blue core line
      const coreGrad = ctx.createLinearGradient(0, cy, width, cy);
      coreGrad.addColorStop(0, 'rgba(129, 140, 248, 0.3)');
      coreGrad.addColorStop(0.45, 'rgba(224, 242, 254, 0.95)');
      coreGrad.addColorStop(0.85, 'rgba(254, 215, 170, 0.98)');
      coreGrad.addColorStop(1, 'rgba(255, 255, 255, 1)');
      ctx.strokeStyle = coreGrad;
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 1.4;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(width, cy);
      ctx.stroke();

      // 3 tight rows of crisp monospace letters along the center horizontal beam (no shadowBlur)
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.shadowBlur = 0;
      for (let r = 0; r < centerRows; r++) {
        const y = cy + (r - 1) * 11;
        for (let c = 0; c < centerCols; c++) {
          const u = ((c / centerCols) + (t * 0.08) % 1) % 1;
          const x = u * width;
          if (Math.random() < 0.025) {
            centerGrid[r][c] = Math.floor(Math.random() * LETTERS.length);
          }

          let mBoost = 0;
          if (mouse.strength > 0.01) {
            const dx = x - mouse.smoothX;
            const dy = y - mouse.smoothY;
            const dSq = dx * dx + dy * dy;
            if (dSq < scrambleSq) {
              mBoost = (1 - Math.sqrt(dSq) / scramblePx) * mouse.strength;
              if (Math.random() < 0.5 * mBoost) {
                centerGrid[r][c] = Math.floor(Math.random() * LETTERS.length);
              }
            }
          }

          const centerWeight = Math.pow(Math.sin(u * Math.PI), 1.4);
          ctx.fillStyle = u > 0.82 ? '#fed7aa' : u > 0.42 && u < 0.62 ? '#e0f2fe' : '#a5b4fc';
          ctx.globalAlpha = Math.min(1, centerWeight * 0.78 + 0.08 + mBoost * 0.5);
          ctx.fillText(LETTERS[centerGrid[r][c]], x, y);
        }
      }

      // Right-edge warm flare glow
      const flare = ctx.createRadialGradient(width * 0.96, cy, 4, width * 0.96, cy, width * 0.16);
      flare.addColorStop(0, 'rgba(255, 237, 213, 0.75)');
      flare.addColorStop(0.35, 'rgba(251, 146, 60, 0.35)');
      flare.addColorStop(1, 'rgba(10, 10, 10, 0)');
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      ctx.fillStyle = flare;
      ctx.fillRect(width * 0.75, cy - height * 0.25, width * 0.25, height * 0.5);

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseleave', onMouseLeave);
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
