"use client";

import { useEffect, useRef } from "react";

// Adapted from Spell UI Animated Gradient (MIT). See spell-ui.LICENSE.
const vertex = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(corner, 0., 1.);
}`;

const fragment = `#version 300 es
precision highp float;
uniform vec2 resolution;
uniform float time;
out vec4 color;

void main() {
  vec2 p = (gl_FragCoord.xy - resolution * .5) / max(resolution.x, resolution.y);
  p = mat2(.866, .5, -.5, .866) * p * 5.;
  for (float i = 1.; i <= 4.; i++) {
    p.x += .75 / i * cos(time + i * 1.5 * p.y);
    p.y += .75 / i * cos(time + i * p.x);
  }
  float pattern = .5 + .5 * sin(p.x) * cos(p.y);
  vec3 tint = mix(vec3(.76, .84, 1.), vec3(.86, .80, 1.), smoothstep(0., .72, pattern));
  tint = mix(tint, vec3(.76, .92, .96), smoothstep(.30, 1., pattern));
  color = vec4(tint, 1.);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

export function AnimatedGradient() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!canvas || motion.matches) return;

    const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
    if (!gl) return;
    const program = gl.createProgram();
    if (!program) return;
    const vs = compile(gl, gl.VERTEX_SHADER, vertex);
    const fs = compile(gl, gl.FRAGMENT_SHADER, fragment);
    if (vs) gl.attachShader(program, vs);
    if (fs) gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    gl.useProgram(program);
    const resolution = gl.getUniformLocation(program, "resolution");
    const time = gl.getUniformLocation(program, "time");
    const start = performance.now();
    const duration = 4600;
    let frame = 0;
    let lastDraw = -Infinity;

    function draw(now: number) {
      const elapsed = now - start;
      if (now - lastDraw >= 32 && canvas && gl) {
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        if (!width || !height || gl.isContextLost()) return;
        const scale = Math.min(1, 900 / Math.max(width, height));
        const w = Math.max(1, Math.round(width * scale));
        const h = Math.max(1, Math.round(height * scale));
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
        gl.viewport(0, 0, w, h);
        gl.uniform2f(resolution, w, h);
        gl.uniform1f(time, Math.min(elapsed, duration) / 2400);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        canvas.dataset.rendered = "true";
        lastDraw = now;
      }
      // Let the decorative background settle before five seconds.
      if (elapsed < duration) frame = requestAnimationFrame(draw);
    }

    const showStatic = () => {
      cancelAnimationFrame(frame);
      delete canvas.dataset.rendered;
    };
    frame = requestAnimationFrame(draw);
    canvas.addEventListener("webglcontextlost", showStatic);
    motion.addEventListener("change", showStatic);
    return () => {
      showStatic();
      canvas.removeEventListener("webglcontextlost", showStatic);
      motion.removeEventListener("change", showStatic);
      gl.deleteProgram(program);
    };
  }, []);

  return <canvas ref={ref} className="auth-gradient" />;
}
