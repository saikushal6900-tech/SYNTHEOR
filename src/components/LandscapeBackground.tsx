import React, { useEffect, useRef } from 'react';

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Endless rolling landscape in StackShield Aurora Teal/Cyan theme.
// Note: all smoothstep(edge0, edge1, x) calls strictly enforce edge0 < edge1 for GLSL ES 1.00.
const FRAGMENT_SHADER = `
precision highp float;
varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_mouseActive;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.01 + vec2(19.3, 37.1);
    a *= 0.48;
  }
  return v;
}

float terrainHeight(vec2 xz) {
  vec2 p = xz * 0.135;
  // Gentle domain warp for natural rolling swells
  vec2 warp = vec2(fbm(p * 0.6 + vec2(0.0, u_time * 0.04)), fbm(p * 0.6 + vec2(4.2, -u_time * 0.03)));
  float base = fbm(p + warp * 0.55);
  return base * 3.4;
}

vec3 calcNormal(vec2 xz) {
  float e = 0.18;
  float hL = terrainHeight(xz - vec2(e, 0.0));
  float hR = terrainHeight(xz + vec2(e, 0.0));
  float hD = terrainHeight(xz - vec2(0.0, e));
  float hU = terrainHeight(xz + vec2(0.0, e));
  return normalize(vec3(hL - hR, 2.0 * e, hD - hU));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y);

  // Cursor Steer
  vec2 steer = (u_mouse - 0.5) * u_mouseActive * 0.45;

  vec3 ro = vec3(steer.x * 2.8, 3.8 + steer.y * 0.7, u_time * 1.35);
  vec3 rd = normalize(vec3(uv.x + steer.x * 0.18, uv.y - 0.09 + steer.y * 0.09, 1.25));

  // Website Aurora Teal/Cyan velvet palette
  vec3 skyCol = vec3(0.027, 0.039, 0.043);   // #070a0b
  vec3 valleyCol = vec3(0.018, 0.055, 0.065); // deep velvet shadow
  vec3 nearCol = vec3(0.031, 0.235, 0.255);   // rich deep teal
  vec3 midCol = vec3(0.078, 0.580, 0.550);    // smooth teal midtone
  vec3 farCol = vec3(0.110, 0.780, 0.740);    // luminous cyan-teal
  vec3 rimCol = vec3(0.650, 0.975, 0.920);    // soft aqua crest highlight

  float t = 0.5;
  float maxDist = 44.0;
  bool hit = false;

  for (int i = 0; i < 80; i++) {
    vec3 p = ro + rd * t;
    float h = terrainHeight(p.xz);
    float d = p.y - h;
    if (d < 0.025) {
      hit = true;
      break;
    }
    t += max(0.10, d * 0.50);
    if (t > maxDist) break;
  }

  vec3 col = skyCol;

  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p.xz);

    // Soft horizon backlight + overhead fill for realistic velvet shading
    vec3 backLight = normalize(vec3(0.08, 0.28, 1.0));
    vec3 keyLight = normalize(vec3(-0.35, 0.65, 0.65));
    float backDiff = max(dot(n, backLight), 0.0);
    float keyDiff = max(dot(n, keyLight), 0.0);
    float fresnel = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 3.2);

    float ramp = clamp(t / 36.0, 0.0, 1.0);
    float heightFactor = smoothstep(0.8, 2.7, p.y);

    vec3 surface = mix(valleyCol, nearCol, smoothstep(0.0, 0.55, keyDiff));
    surface = mix(surface, midCol, heightFactor * 0.65);
    surface = mix(surface, farCol, smoothstep(0.25, 0.95, ramp) * (0.45 + 0.55 * heightFactor));

    // Velvet subsurface glow on wave crests + soft specular sheen
    col = surface * (0.35 + 0.65 * keyDiff);
    col += farCol * pow(backDiff, 2.0) * 0.35 * heightFactor;
    col += rimCol * fresnel * (0.38 + 0.62 * heightFactor) * (1.0 - ramp * 0.35);

    // Smooth atmospheric haze into #070a0b sky
    float fog = smoothstep(20.0, maxDist, t);
    col = mix(col, skyCol, fog);
  }

  // Subtle horizon atmospheric mist
  float horizonGlow = exp(-abs(uv.y + 0.06) * 8.0) * 0.12;
  col += farCol * horizonGlow;

  // Vignette
  vec2 vUv = v_uv * 2.0 - 1.0;
  float vig = 1.0 - dot(vUv, vUv) * 0.18;
  col *= clamp(vig, 0.68, 1.0);

  // Subtle film grain to prevent banding
  float g = (hash(gl_FragCoord.xy + fract(u_time) * 100.0) - 0.5) * 0.038;
  col += g;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export const LandscapeBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const mouse = { x: 0.5, y: 0.5, sx: 0.5, sy: 0.5, active: 0, targetActive: 0 };
    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      mouse.x = (e.clientX - rect.left) / rect.width;
      mouse.y = 1.0 - (e.clientY - rect.top) / rect.height;
      mouse.targetActive = 1;
    };
    const onLeave = () => {
      mouse.targetActive = 0;
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('mouseleave', onLeave);

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    });

    const compile = (glCtx: WebGLRenderingContext, type: number, src: string) => {
      const s = glCtx.createShader(type);
      if (!s) return null;
      glCtx.shaderSource(s, src);
      glCtx.compileShader(s);
      if (!glCtx.getShaderParameter(s, glCtx.COMPILE_STATUS)) {
        glCtx.deleteShader(s);
        return null;
      }
      return s;
    };

    const vs = gl ? compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER) : null;
    const fs = gl ? compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER) : null;
    const prog = gl && vs && fs ? gl.createProgram() : null;

    let webglReady = false;
    if (gl && prog && vs && fs) {
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      webglReady = Boolean(gl.getProgramParameter(prog, gl.LINK_STATUS));
    }

    if (gl && prog && webglReady) {
      gl.useProgram(prog);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );
      const posLoc = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      const uRes = gl.getUniformLocation(prog, 'u_res');
      const uTime = gl.getUniformLocation(prog, 'u_time');
      const uMouse = gl.getUniformLocation(prog, 'u_mouse');
      const uMouseActive = gl.getUniformLocation(prog, 'u_mouseActive');

      const resize = () => {
        const parent = canvas.parentElement;
        const w = parent ? parent.clientWidth : window.innerWidth;
        const h = parent ? parent.clientHeight : window.innerHeight;
        if (w <= 0 || h <= 0) return;
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        gl.viewport(0, 0, canvas.width, canvas.height);
      };

      resize();
      window.addEventListener('resize', resize);
      const ro =
        typeof ResizeObserver !== 'undefined' && canvas.parentElement
          ? new ResizeObserver(resize)
          : null;
      if (ro && canvas.parentElement) ro.observe(canvas.parentElement);

      let rafId = 0;
      const start = performance.now();
      const render = (now: number) => {
        if (!document.hidden) {
          if (canvas.width <= 0 || canvas.height <= 0) resize();
          mouse.sx += (mouse.x - mouse.sx) * 0.08;
          mouse.sy += (mouse.y - mouse.sy) * 0.08;
          mouse.active += (mouse.targetActive - mouse.active) * 0.06;

          gl.uniform2f(uRes, canvas.width, canvas.height);
          gl.uniform1f(uTime, (now - start) * 0.001);
          gl.uniform2f(uMouse, mouse.sx, mouse.sy);
          gl.uniform1f(uMouseActive, mouse.active);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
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
        gl.deleteBuffer(buf);
        gl.deleteProgram(prog);
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
      };
    }

    // 2D Canvas fallback if WebGL is unavailable
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseleave', onLeave);
      };
    }

    const resize2d = () => {
      const parent = canvas.parentElement;
      const w = parent ? parent.clientWidth : window.innerWidth;
      const h = parent ? parent.clientHeight : window.innerHeight;
      if (w <= 0 || h <= 0) return;
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    resize2d();
    window.addEventListener('resize', resize2d);

    let raf2d = 0;
    const render2d = (now: number) => {
      if (!document.hidden) {
        const w = canvas.width;
        const h = canvas.height;
        const t = now * 0.001;
        ctx.fillStyle = '#070a0b';
        ctx.fillRect(0, 0, w, h);

        const layers = [
          { baseY: 0.62, amp: 28, freq: 0.0045, speed: 0.5, fill: 'rgba(13, 148, 136, 0.25)', stroke: 'rgba(153, 246, 228, 0.5)' },
          { baseY: 0.70, amp: 34, freq: 0.0038, speed: 0.75, fill: 'rgba(20, 184, 166, 0.30)', stroke: 'rgba(94, 234, 212, 0.65)' },
          { baseY: 0.79, amp: 38, freq: 0.0032, speed: 1.0, fill: 'rgba(6, 44, 48, 0.85)', stroke: 'rgba(34, 211, 238, 0.75)' },
        ];

        for (let li = 0; li < layers.length; li++) {
          const L = layers[li];
          ctx.beginPath();
          ctx.moveTo(0, h);
          for (let x = 0; x <= w; x += 12) {
            const y =
              h * L.baseY +
              Math.sin(x * L.freq + t * L.speed + li) * L.amp +
              Math.cos(x * L.freq * 1.9 - t * L.speed * 0.7) * (L.amp * 0.45);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(w, h);
          ctx.closePath();
          ctx.fillStyle = L.fill;
          ctx.fill();
          ctx.strokeStyle = L.stroke;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      raf2d = window.requestAnimationFrame(render2d);
    };
    raf2d = window.requestAnimationFrame(render2d);

    return () => {
      window.cancelAnimationFrame(raf2d);
      window.removeEventListener('resize', resize2d);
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
