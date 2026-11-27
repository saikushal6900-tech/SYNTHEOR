import React, { useEffect, useRef } from 'react';

const VERTEX_SHADER = `
  attribute vec2 a_pos;
  varying vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }
`;

// Ember preset: #ffd29a, #ff8a4c, #ffb36b, Glow 2, Rim Width 0.2, Sharpness 2.5,
// Shimmer 1.5, Scale 1.6, Speed 0.5, Turbulence 1, Fluidity 0.1, Flow Down,
// Cursor Magnet + Click Swirl
const FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 v_uv;

  uniform vec2 u_res;
  uniform float u_time;
  uniform vec2 u_mouse;
  uniform float u_mouseActive;
  uniform vec2 u_clickPos;
  uniform float u_clickTime;

  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(dot(hash2(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0)),
          dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
      mix(dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)),
          dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.02;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / u_res.xy;
    float aspect = u_res.x / max(1.0, u_res.y);
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * 1.6; // Scale: 1.6

    float t = u_time * 0.5; // Speed: 0.5

    // Flow direction: Down
    p.y += t * 0.28;

    // Cursor Magnet (Cursor Radius: 0.35, Cursor Strength: 1.0)
    vec2 m = (u_mouse - 0.5) * vec2(aspect, 1.0) * 1.6;
    m.y += t * 0.28;
    vec2 toMouse = p - m;
    float mDist = length(toMouse);
    if (u_mouseActive > 0.01 && mDist < 0.56) {
      float pull = (1.0 - mDist / 0.56);
      pull = pull * pull * u_mouseActive;
      p -= normalize(toMouse + vec2(0.0001)) * pull * 0.16;
    }

    // Click Swirl
    float clickAge = u_time - u_clickTime;
    if (clickAge > 0.0 && clickAge < 2.2) {
      vec2 c = (u_clickPos - 0.5) * vec2(aspect, 1.0) * 1.6;
      c.y += t * 0.28;
      vec2 dc = p - c;
      float cd = length(dc);
      float fade = exp(-clickAge * 1.6) * exp(-cd * 2.2);
      float ang = fade * 2.4;
      float s = sin(ang), cs = cos(ang);
      p = c + mat2(cs, -s, s, cs) * dc;
    }

    // Domain-warped FBM for organic liquid contours (Turbulence: 1, Fluidity: 0.1)
    vec2 q = vec2(
      fbm(p + vec2(0.0, t * 0.18)),
      fbm(p + vec2(5.2, -t * 0.14))
    );
    float f = fbm(p + q * 1.15 + vec2(t * 0.08, -t * 0.12));

    // Contour rim lines (Sharpness: 2.5, Rim Width: 0.2)
    float contourA = abs(fract(f * 2.4) - 0.5) * 2.0;
    float contourB = abs(fract(f * 1.35 + 0.35) - 0.5) * 2.0;

    float rim = pow(max(0.0, 1.0 - contourA / 0.22), 2.5);
    float fineLine = pow(max(0.0, 1.0 - contourB / 0.09), 3.0) * 0.55;

    // Shimmer (1.5)
    float shimmer = 0.72 + 0.28 * sin(f * 14.0 + u_time * 1.8 + p.x * 3.0);
    float intensity = (rim * 1.15 + fineLine) * shimmer;

    // Aurora Teal/Cyan palette: #99f6e4, #14b8a6, #2dd4bf
    vec3 col1 = vec3(0.600, 0.965, 0.894);   // #99f6e4
    vec3 col2 = vec3(0.078, 0.722, 0.651);   // #14b8a6
    vec3 col3 = vec3(0.176, 0.831, 0.749);   // #2dd4bf
    vec3 baseBg = vec3(0.027, 0.039, 0.043); // #070a0b

    vec3 emberCol = mix(col2, col3, smoothstep(0.15, 0.65, intensity));
    emberCol = mix(emberCol, col1, smoothstep(0.65, 1.25, intensity));

    // Subtle soft ambient glow (Glow: 2)
    float softGlow = pow(max(0.0, 1.0 - contourA / 0.55), 2.0) * 0.22;
    vec3 finalCol = baseBg + emberCol * (intensity * 0.78 + softGlow);

    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

export const EmberBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        gl.deleteShader(s);
        return null;
      }
      return s;
    };

    const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');
    const uMouseActive = gl.getUniformLocation(prog, 'u_mouseActive');
    const uClickPos = gl.getUniformLocation(prog, 'u_clickPos');
    const uClickTime = gl.getUniformLocation(prog, 'u_clickTime');

    let width = 1;
    let height = 1;
    const mouse = { x: 0.5, y: 0.5, smoothX: 0.5, smoothY: 0.5, active: 0, targetActive: 0 };
    const click = { x: 0.5, y: 0.5, time: -10 };

    const resize = () => {
      const parent = canvas.parentElement;
      const dpr = 1;
      width = parent ? parent.clientWidth : window.innerWidth;
      height = parent ? parent.clientHeight : window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    resize();
    window.addEventListener('resize', resize);

    const onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = (e.clientX - rect.left) / Math.max(1, rect.width);
      mouse.y = 1.0 - (e.clientY - rect.top) / Math.max(1, rect.height);
      mouse.targetActive = 1;
    };

    const onMouseLeave = () => {
      mouse.targetActive = 0;
    };

    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      click.x = (e.clientX - rect.left) / Math.max(1, rect.width);
      click.y = 1.0 - (e.clientY - rect.top) / Math.max(1, rect.height);
      click.time = performance.now() * 0.001;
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
      mouse.smoothX += (mouse.x - mouse.smoothX) * 0.1;
      mouse.smoothY += (mouse.y - mouse.smoothY) * 0.1;
      mouse.active += (mouse.targetActive - mouse.active) * 0.08;

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, t);
      gl.uniform2f(uMouse, mouse.smoothX, mouse.smoothY);
      gl.uniform1f(uMouseActive, mouse.active);
      gl.uniform2f(uClickPos, click.x, click.y);
      gl.uniform1f(uClickTime, click.time);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseleave', onMouseLeave);
      window.removeEventListener('click', onClick);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buf);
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
