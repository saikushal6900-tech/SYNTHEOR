import React, { useEffect, useRef } from 'react';

const GLYPHS =
  'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789ABCDEF';
const FONT_SIZE = 16;

interface RainColumn {
  x: number;
  y: number;
  speed: number;
  length: number;
  depth: number; // 0.35 (far/dim) to 1.0 (near/bright)
  chars: number[];
  tick: number;
}

export const MatrixRainBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let columns: RainColumn[] = [];
    let rows = 0;

    const mouse = { x: -9999, y: -9999, active: false };

    const initColumns = () => {
      const colCount = Math.ceil(width / FONT_SIZE);
      rows = Math.ceil(height / FONT_SIZE) + 2;
      columns = [];
      for (let i = 0; i < colCount; i++) {
        // Stagger multiple streams or varying depths for rich layering
        const depth = 0.35 + Math.random() * 0.65;
        const chars = new Array(rows).fill(0).map(() => Math.floor(Math.random() * GLYPHS.length));
        columns.push({
          x: i * FONT_SIZE + FONT_SIZE * 0.5,
          y: Math.random() * -rows * 1.2,
          speed: (6 + Math.random() * 11) * (0.65 + depth * 0.55),
          length: Math.floor(10 + Math.random() * 18),
          depth,
          chars,
          tick: Math.random() * 10,
        });
      }
    };

    const resize = () => {
      const parent = canvas.parentElement;
      width = parent ? parent.clientWidth : window.innerWidth;
      height = parent ? parent.clientHeight : window.innerHeight;
      if (width <= 0 || height <= 0) return;
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      initColumns();
    };

    resize();
    window.addEventListener('resize', resize);
    const ro =
      typeof ResizeObserver !== 'undefined' && canvas.parentElement
        ? new ResizeObserver(resize)
        : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
      mouse.active = true;
    };
    const onLeave = () => {
      mouse.active = false;
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('mouseleave', onLeave);

    let rafId = 0;
    let lastTime = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) * 0.001);
      lastTime = now;

      if (!document.hidden && width > 0 && height > 0) {
        // Deep #070a0b background
        ctx.fillStyle = '#070a0b';
        ctx.fillRect(0, 0, width, height);

        // Subtle teal vertical aura behind streams
        const bgGrad = ctx.createRadialGradient(
          width * 0.5,
          height * 0.55,
          width * 0.05,
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.7
        );
        bgGrad.addColorStop(0, 'rgba(13, 148, 136, 0.12)');
        bgGrad.addColorStop(0.6, 'rgba(6, 44, 48, 0.06)');
        bgGrad.addColorStop(1, 'rgba(7, 10, 11, 0)');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);

        ctx.font = `600 ${FONT_SIZE - 2}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (let i = 0; i < columns.length; i++) {
          const col = columns[i];
          col.y += col.speed * dt;
          col.tick += dt * 8;

          // Occasional glyph mutation near head
          if (Math.random() < 0.12) {
            const mutIdx = Math.floor(Math.random() * rows);
            col.chars[mutIdx] = Math.floor(Math.random() * GLYPHS.length);
          }

          const headRow = Math.floor(col.y);
          if (headRow - col.length > rows) {
            col.y = -Math.random() * 14;
            col.speed = (6 + Math.random() * 11) * (0.65 + col.depth * 0.55);
            col.length = Math.floor(10 + Math.random() * 18);
          }

          const startRow = Math.max(0, headRow - col.length);
          const endRow = Math.min(rows - 1, headRow);

          for (let r = startRow; r <= endRow; r++) {
            const distFromHead = headRow - r;
            const y = r * FONT_SIZE + FONT_SIZE * 0.5;
            const ch = GLYPHS[col.chars[r % rows]];

            // Cursor proximity glow
            let cursorBoost = 0;
            if (mouse.active) {
              const dx = col.x - mouse.x;
              const dy = y - mouse.y;
              const dSq = dx * dx + dy * dy;
              if (dSq < 18000) {
                cursorBoost = (1 - Math.sqrt(dSq) / 134) * 0.45;
              }
            }

            if (distFromHead === 0) {
              // Bright luminous head
              ctx.globalAlpha = Math.min(1, 0.95 * col.depth + cursorBoost);
              ctx.fillStyle = col.depth > 0.72 ? '#ecfeff' : '#99f6e4';
              ctx.shadowColor = '#2dd4bf';
              ctx.shadowBlur = col.depth > 0.72 ? 12 : 6;
              ctx.fillText(ch, col.x, y);
              ctx.shadowBlur = 0;
            } else {
              const trailRatio = 1 - distFromHead / col.length;
              const alpha = Math.pow(trailRatio, 1.55) * col.depth * 0.85 + cursorBoost * 0.4;
              if (alpha <= 0.02) continue;

              ctx.globalAlpha = Math.min(1, alpha);
              if (trailRatio > 0.72) {
                ctx.fillStyle = '#5eead4';
              } else if (trailRatio > 0.35) {
                ctx.fillStyle = '#14b8a6';
              } else {
                ctx.fillStyle = '#0f766e';
              }
              ctx.fillText(ch, col.x, y);
            }
          }
        }
        ctx.globalAlpha = 1;
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      if (ro) ro.disconnect();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseleave', onLeave);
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
