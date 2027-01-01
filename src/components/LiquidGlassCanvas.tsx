import React, { useEffect, useRef, useState } from 'react';

export interface LiquidGlassCanvasProps {
  /** Width of the glass notch in CSS pixels */
  width: number;
  /** Height of the glass notch in CSS pixels */
  height: number;
  /** Bottom squircle corner radius in CSS pixels (top edge stays flat/flush) */
  cornerRadius?: number;
  /** Opacity slider value (25–100) controlling lens density / brightness compression */
  opacity?: number;
  /** Frosting slider value (0–100) controlling blur & matte smoke (default 25) */
  frosting?: number;
  /** Optional static backdrop image (used in Settings live preview) */
  backdropImageSrc?: string;
  /** Full stage dimensions matching the backdrop image (object-cover object-top) */
  stageWidth?: number;
  stageHeight?: number;
  /** Horizontal offset of notch inside the backdrop stage (defaults to centered) */
  notchOffsetX?: number;
  /** Vertical offset of notch inside the backdrop stage (defaults to 0 / flush top) */
  notchOffsetY?: number;
  /** Enable live desktop capture refraction (Electron overlay with WDA_EXCLUDEFROMCAPTURE) */
  useDesktopCapture?: boolean;
  /** Callback fired whenever WebGL2 live shader readiness changes */
  onReadyChange?: (ready: boolean) => void;
  /** External pointer press/hover light coordinates (relative to notch) */
  className?: string;
}

const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 t = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(t * 2.0 - 1.0, 0.0, 1.0);
}
`;

/**
 * Fragment shader faithfully adapted from BubuOS (shader/glass.hlsl):
 * - Continuous-corner squircle SDF (flat top edge, squircle bottom corners)
 * - Exponential lens refraction profile + spine reflection trick around corners
 * - Chromatic aberration splitting (collapsed to 1 tap away from curved rims)
 * - Golden-angle disc blur sampling mipmaps (20 taps high, 8 taps integrated GPU)
 * - Luminosity-preserving KitFill (SetLum) + Gaussian CDF KitInner lip highlights
 * - Subtle film grain + radial Overlay press light
 */
const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uBg;
uniform vec2 uSize;        // glass canvas size in device px
uniform float uDpr;        // device pixel ratio
uniform float uTime;       // elapsed seconds
uniform float uCornerR;    // corner radius in CSS px
uniform float uOpacity;    // 0..1 from settings slider (higher = denser brightness compression)
uniform float uFrost;      // 0..1 from frosting slider (0 = crystal clear, 1 = matte frosted)
uniform vec4 uBgRect;      // (u0, v0, uScale, vScale) maps canvas UV [0..1] -> texture UV [0..1]
uniform vec2 uTexSize;     // source texture size in px
uniform float uLowPerf;    // 1.0 on integrated / software GPUs (8 taps instead of 20)
uniform vec4 uPress;       // x = strength (0..1), yz = pos in CSS px, w = radius in CSS px
uniform float uMode;       // 0.0 = regular dark liquid glass, 1.0 = subtle bright tint

out vec4 outColor;

// BubuOS continuous-corner ("squircle") SDF
float sdRoundRect(vec2 p, vec2 b, float r) {
  float k = clamp((min(b.x, b.y) / max(r, 0.01) - 1.0) / 0.4, 0.0, 1.0);
  if (k > 0.001 && r > 0.5) {
    float R = r * (1.0 + 0.4 * k);
    float n = 2.0 + 0.96 * k;
    vec2 q = abs(p) - b + R;
    float d1 = max(q.x, q.y);
    if (min(q.x, q.y) > 0.0) {
      d1 = pow(pow(abs(q.x), n) + pow(abs(q.y), n), 1.0 / n);
    }
    return d1 - R;
  }
  vec2 d = abs(p) - b + r;
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - r;
}

float Lum(vec3 c) {
  return dot(c, vec3(0.30, 0.59, 0.11));
}

// Blend mode "Luminosity" (from BubuOS SetLum)
vec3 SetLum(vec3 c, float l) {
  c += l - Lum(c);
  float n = min(c.r, min(c.g, c.b));
  float x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = l + (c - l) * l / max(l - n, 1e-4);
  if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(x - l, 1e-4);
  return c;
}

// Normal CDF approximation used by BubuOS for silky Gaussian inner shadows/highlights
float Cdf(float z) {
  float t = 1.0 / (1.0 + 0.2316419 * abs(z));
  float q = 0.3989423 * exp(-0.5 * z * z) * t * (
    0.3193815 + t * (
      -0.3565638 + t * (
        1.781478 + t * (-1.821256 + t * 1.330274)
      )
    )
  );
  return z > 0.0 ? 1.0 - q : q;
}

float Inner(vec2 p, vec2 h, float r, vec2 off, float spread, float blur) {
  vec2 b = h - spread;
  return Cdf(sdRoundRect(p - off, b, max(r - spread, 0.0)) / max(blur * 0.5, 0.05));
}

float noise(vec2 co) {
  return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
}

// Crystal-clear neutral lens fill:
// Leaves dark content untouched & vivid, while cleanly taming bright/white areas
// behind the notch (like white webpages or bright ribbons) so white text stays razor-sharp.
vec3 GlassFill(vec3 c, float density, float frost) {
  float l0 = Lum(c);
  float brightMask = smoothstep(0.28, 0.85, l0);
  float dimStrength = brightMask * clamp(mix(0.45, 0.72, density) + frost * 0.20, 0.0, 0.88);
  c = mix(c, SetLum(c, mix(0.28, 0.20, frost)), dimStrength);

  // Tiny contrast boost to keep the refracted image crisp and wet-looking
  float l1 = Lum(c);
  c = clamp(l1 + (c - l1) * mix(1.14, 1.04, frost), 0.0, 1.0);
  return max(c, vec3(0.02));
}

// Soft feathered internal lens reflections & volume (NO harsh white stroke/outline)
vec3 GlassInner(vec2 p, vec2 h, float r, float d_edge) {
  vec2 nApprox = normalize(p + vec2(0.0001));
  float bottomBias = smoothstep(-0.25, 0.9, nApprox.y);
  float sideCatch = abs(nApprox.x);

  // Wide, silky bevel sheen that melts into the curved glass edge
  float softLip = (0.12 + 0.09 * bottomBias) * Inner(p, h, r, vec2(0.0, 2.8), -2.8, 3.2);
  float sideSheen = (0.04 + 0.03 * sideCatch) * (
    Inner(p, h, r, vec2(-2.2, 0.0), -2.2, 3.0) +
    Inner(p, h, r, vec2( 2.2, 0.0), -2.2, 3.0)
  );

  // Soft internal caustic glow along the lower curve for real 3D slab depth
  float caustic = 0.09 * Inner(p, h, r, vec2(0.0, 16.0), -16.0, 16.0);

  // Subtle convex curvature sheen across the upper face
  float faceSheen = 0.025 * (1.0 - smoothstep(0.0, h.y * 0.55, d_edge)) * (1.0 - bottomBias * 0.45);

  return vec3(softLip + sideSheen + caustic + faceSheen);
}

void main() {
  // Top-left origin matching Direct3D / BubuOS shader coordinates
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 pixelCoord = px / uDpr;
  vec2 fullCss = uSize / uDpr;

  // Shift top edge far above y = 0 so the notch sits flat & flush at the top bezel,
  // while sides and bottom corners get full continuous-squircle refraction.
  float extTop = max(uCornerR * 2.2, 72.0);
  vec2 halfSize = vec2(fullCss.x * 0.5, (fullCss.y + extTop) * 0.5);
  vec2 center = vec2(fullCss.x * 0.5, fullCss.y - halfSize.y);
  vec2 p = pixelCoord - center;

  float sd = sdRoundRect(p, halfSize, uCornerR);
  float cov = clamp(0.5 - sd * uDpr, 0.0, 1.0);
  if (cov <= 0.001) {
    outColor = vec4(0.0);
    return;
  }

  // Decoupled frosting control: 0 = pure optical lens, 0.25 (default) = ~2.5px silky frost, 1 = matte frosted
  float density = clamp((uOpacity - 0.25) / 0.75, 0.0, 1.0);
  float frost = clamp(uFrost, 0.0, 1.0);
  float refractionStrength = mix(2.70, 1.85, frost);
  float edgeThickness = mix(5.0, 7.2, frost);
  // Subtle, authentic optical dispersion (avoids harsh RGB rainbow fringing along sharp edges)
  float chromaticAberration = mix(0.014, 0.008, frost);
  float blurRadius = frost * 10.0; // CSS px: 0% -> 0px, 25% -> 2.5px, 100% -> 10px
  float rimFactor = 1.0;

  float d_edge = max(-sd, 0.0);
  float slope = exp(-d_edge / edgeThickness) / edgeThickness;
  vec2 normal2D = vec2(0.0);

  if (d_edge < 4.5 || slope * refractionStrength * 120.0 * uDpr > 0.03) {
    float eps = 1.0;
    float sd_dx = sdRoundRect(p + vec2(eps, 0.0), halfSize, uCornerR);
    float sd_dy = sdRoundRect(p + vec2(0.0, eps), halfSize, uCornerR);
    vec2 grad = vec2(sd_dx - sd, sd_dy - sd) / eps;
    vec2 n_dir = length(grad) > 0.001 ? normalize(grad) : vec2(0.0);

    float borderRim = d_edge < 4.0 ? (4.0 - d_edge) * 0.14 : 0.0;
    normal2D = -n_dir * (slope * refractionStrength * 120.0 + borderRim * 28.0 * rimFactor);

    // BubuOS spine reflection: near the outermost rim, aim inward toward the rounded inner spine
    // so background shapes wrap seamlessly around the bottom squircle corners.
    float reach = refractionStrength * 120.0 / edgeThickness + 12.0 * rimFactor;
    vec2 spine = max(halfSize - max(reach, uCornerR), 0.0);
    vec2 to = clamp(p, -spine, spine) - p;
    float len = length(to);
    float far = reach >= uCornerR ? clamp((len + d_edge) / max(reach, 0.01), 1.0, 1.45) : 1.0;
    float w = (1.0 - smoothstep(1.2, 3.8, d_edge)) * step(0.5, len);
    vec2 aim = to / max(len, 0.5) * far;
    float bend = slope * refractionStrength * 120.0 + borderRim * 28.0 * rimFactor;
    normal2D = mix(normal2D, aim * bend, exp(-d_edge * d_edge / (2.0 * 7.5 * 7.5)) * step(0.5, len));
    normal2D = mix(normal2D, aim * reach, w);
  }

  // Convert pixel refraction offset into source texture UV offset
  vec2 invTex = 1.0 / max(uTexSize, vec2(1.0));
  vec2 lo = 0.5 * invTex;
  vec2 hi = 1.0 - lo;

  vec2 canvasUv = px / max(uSize, vec2(1.0));
  vec2 uvBase = uBgRect.xy + canvasUv * uBgRect.zw;
  vec2 uvScalePerCanvasPx = uBgRect.zw / max(uSize, vec2(1.0));
  vec2 uvOffset = normal2D * uDpr * uvScalePerCanvasPx;

  vec2 uvR = clamp(uvBase + uvOffset * (1.0 + chromaticAberration * 4.0), lo, hi);
  vec2 uvG = clamp(uvBase + uvOffset, lo, hi);
  vec2 uvB = clamp(uvBase + uvOffset * (1.0 - chromaticAberration * 4.0), lo, hi);

  // Fast sampling path:
  // - <= 0.35px: single razor-sharp RGB-split lookup
  // - 0.35–4.5px: 6-tap rotated disc at mip level 0 (ZERO mipmap rebuilds -> 60fps even at default 40%!)
  // - > 4.5px: golden-angle disc using mipmaps (smooth wide matte frost)
  vec3 refracted = vec3(0.0);
  if (blurRadius > 4.5) {
    float lod = max(log2(max(blurRadius * uDpr / 2.2, 1.0)), 0.0);
    vec2 rad = blurRadius * uDpr * uvScalePerCanvasPx;
    vec2 split = uvOffset * chromaticAberration * 4.0 * uTexSize;
    int taps = uLowPerf > 0.5 ? 6 : 12;

    if (dot(split, split) < 0.0225) {
      for (int k = 0; k < 12; k++) {
        if (k >= taps) break;
        float a = float(k) * 2.39996323;
        vec2 b = vec2(cos(a), sin(a)) * sqrt((float(k) + 0.5) / float(taps)) * rad;
        refracted += textureLod(uBg, clamp(uvG + b, lo, hi), lod).rgb;
      }
      refracted /= float(taps);
    } else {
      for (int k = 0; k < 12; k++) {
        if (k >= taps) break;
        float a = float(k) * 2.39996323;
        vec2 b = vec2(cos(a), sin(a)) * sqrt((float(k) + 0.5) / float(taps)) * rad;
        refracted.r += textureLod(uBg, clamp(uvR + b, lo, hi), lod).r;
        refracted.g += textureLod(uBg, clamp(uvG + b, lo, hi), lod).g;
        refracted.b += textureLod(uBg, clamp(uvB + b, lo, hi), lod).b;
      }
      refracted /= float(taps);
    }
  } else if (blurRadius > 0.35) {
    vec2 rad = blurRadius * uDpr * uvScalePerCanvasPx;
    vec2 split = uvOffset * chromaticAberration * 4.0 * uTexSize;
    vec3 acc = vec3(
      textureLod(uBg, uvR, 0.0).r,
      textureLod(uBg, uvG, 0.0).g,
      textureLod(uBg, uvB, 0.0).b
    );
    // Away from curved rims there is no chromatic split: 1 fetch per tap instead of 3 (3x faster!)
    if (dot(split, split) < 0.0225) {
      for (int k = 0; k < 6; k++) {
        float a = float(k) * 1.04719755 + 0.45;
        vec2 b = vec2(cos(a), sin(a)) * rad * 0.65;
        acc += textureLod(uBg, clamp(uvG + b, lo, hi), 0.0).rgb;
      }
    } else {
      for (int k = 0; k < 6; k++) {
        float a = float(k) * 1.04719755 + 0.45;
        vec2 b = vec2(cos(a), sin(a)) * rad * 0.65;
        acc.r += textureLod(uBg, clamp(uvR + b, lo, hi), 0.0).r;
        acc.g += textureLod(uBg, clamp(uvG + b, lo, hi), 0.0).g;
        acc.b += textureLod(uBg, clamp(uvB + b, lo, hi), 0.0).b;
      }
    }
    refracted = acc / 7.0;
  } else {
    // Ultra-fast razor-sharp refraction (single pass RGB dispersion)
    refracted = vec3(
      textureLod(uBg, uvR, 0.0).r,
      textureLod(uBg, uvG, 0.0).g,
      textureLod(uBg, uvB, 0.0).b
    );
  }

  // Neutral lens fill driven by frosting slider
  vec3 g = GlassFill(refracted, density, frost);

  // Subtle curved inner absorption shade gives physical thickness without any border stroke
  float innerDepthShade = exp(-d_edge / 6.5) * 0.14;
  g *= (1.0 - innerDepthShade);

  // Neutral frosted smoke controlled directly by Frosting slider (0% -> 0, 25% -> ~10.5%, 100% -> 42%)
  vec3 neutralSmoke = vec3(0.06, 0.06, 0.065);
  g = mix(g, neutralSmoke, frost * 0.42);

  // Soft internal bevel sheen & lower caustic glow (no hard white rim stroke)
  g += GlassInner(p, halfSize, uCornerR, d_edge);

  // BubuOS press light (neutral white radial gradient with Overlay blend)
  if (uPress.x > 0.001) {
    float q = clamp(length(pixelCoord - uPress.yz) / max(uPress.w, 1.0), 0.0, 1.0);
    float a = uPress.x * (1.0 - smoothstep(0.0, 1.0, q));
    vec3 ov = clamp(2.0 * g, 0.0, 1.0);
    g = mix(g, ov, 0.42 * a) + 0.045 * a;
  }

  // Very subtle anti-banding grain
  g += (noise(px + vec2(uTime * 12.0, 0.0)) - 0.5) * 0.009;

  // Output premultiplied alpha (no artificial outer white stroke)
  outColor = vec4(clamp(g, 0.0, 1.0) * cov, cov);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[LiquidGlass] Shader compile error:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function detectLowPerfGpu(gl: WebGL2RenderingContext): boolean {
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (!dbg) return false;
    const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
    return /intel|uhd|iris|vega|swiftshader|llvmpipe|software|radeon\(tm\) graphics/.test(renderer);
  } catch {
    return false;
  }
}

export const LiquidGlassCanvas: React.FC<LiquidGlassCanvasProps> = ({
  width,
  height,
  cornerRadius = 32,
  opacity = 96,
  frosting = 40,
  backdropImageSrc,
  stageWidth,
  stageHeight,
  notchOffsetX,
  notchOffsetY = 0,
  useDesktopCapture = false,
  onReadyChange,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    width,
    height,
    cornerRadius,
    opacity,
    frosting,
    stageWidth,
    stageHeight,
    notchOffsetX,
    notchOffsetY,
  });
  propsRef.current = {
    width,
    height,
    cornerRadius,
    opacity,
    frosting,
    stageWidth,
    stageHeight,
    notchOffsetX,
    notchOffsetY,
  };

  const onReadyChangeRef = useRef(onReadyChange);
  onReadyChangeRef.current = onReadyChange;

  const stateRef = useRef<{
    dirty: boolean;
    hasTexture: boolean;
    texAllocated: boolean;
    mipmapsEnabled: boolean;
    texW: number;
    texH: number;
    videoFramePending: boolean;
    pressStrength: number;
    pressTarget: number;
    pressX: number;
    pressY: number;
    lowPerf: boolean;
    captureBounds: {
      displayX: number;
      displayY: number;
      displayW: number;
      displayH: number;
      overlayX: number;
      overlayY: number;
      overlayW: number;
      overlayH: number;
    } | null;
    gl: WebGL2RenderingContext | null;
    tex: WebGLTexture | null;
    video: HTMLVideoElement | null;
    lastVideoTime: number;
    wake: ((immediate?: boolean) => void) | null;
  }>({
    dirty: true,
    hasTexture: false,
    texAllocated: false,
    mipmapsEnabled: false,
    texW: 1,
    texH: 1,
    videoFramePending: false,
    pressStrength: 0,
    pressTarget: 0,
    pressX: width / 2,
    pressY: height / 2,
    lowPerf: false,
    captureBounds: null,
    gl: null,
    tex: null,
    video: null,
    lastVideoTime: -1,
    wake: null,
  });

  const [ready, setReady] = useState(false);

  // Trigger redraw whenever layout/style props change
  useEffect(() => {
    stateRef.current.dirty = true;
    stateRef.current.wake?.();
  }, [width, height, cornerRadius, opacity, frosting, stageWidth, stageHeight, notchOffsetX, notchOffsetY]);

  // Initialize WebGL2 pipeline once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      desynchronized: true,
      powerPreference: 'default',
    });
    if (!gl) {
      onReadyChangeRef.current?.(false);
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      onReadyChangeRef.current?.(false);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      onReadyChangeRef.current?.(false);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('[LiquidGlass] Program link error:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      onReadyChangeRef.current?.(false);
      return;
    }

    const vao = gl.createVertexArray();
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    // Start with fast LINEAR filtering; enable mipmaps only when blurRadius actually needs them
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([18, 18, 20, 255]));

    const locs = {
      uBg: gl.getUniformLocation(program, 'uBg'),
      uSize: gl.getUniformLocation(program, 'uSize'),
      uDpr: gl.getUniformLocation(program, 'uDpr'),
      uTime: gl.getUniformLocation(program, 'uTime'),
      uCornerR: gl.getUniformLocation(program, 'uCornerR'),
      uOpacity: gl.getUniformLocation(program, 'uOpacity'),
      uFrost: gl.getUniformLocation(program, 'uFrost'),
      uBgRect: gl.getUniformLocation(program, 'uBgRect'),
      uTexSize: gl.getUniformLocation(program, 'uTexSize'),
      uLowPerf: gl.getUniformLocation(program, 'uLowPerf'),
      uPress: gl.getUniformLocation(program, 'uPress'),
    };

    const st = stateRef.current;
    st.gl = gl;
    st.tex = tex;
    st.lowPerf = detectLowPerfGpu(gl);
    st.texAllocated = false;
    st.mipmapsEnabled = false;
    st.dirty = true;

    gl.useProgram(program);
    gl.uniform1i(locs.uBg, 0);
    gl.bindVertexArray(vao);
    // Single fullscreen triangle overwrites every pixel (including transparent corners),
    // so blending and gl.clear are unnecessary and save GPU bandwidth every frame.
    gl.disable(gl.BLEND);

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t0 = performance.now();
    let disposed = false;
    let rafId = 0;

    const uploadVideoFrame = (video: HTMLVideoElement, needsMips: boolean) => {
      if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      try {
        // Reuse GPU texture allocation with texSubImage2D for zero-reallocation 60fps updates
        if (!st.texAllocated || st.texW !== video.videoWidth || st.texH !== video.videoHeight) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
          st.texAllocated = true;
          st.texW = video.videoWidth;
          st.texH = video.videoHeight;
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
        }

        if (needsMips) {
          if (!st.mipmapsEnabled) {
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            st.mipmapsEnabled = true;
          }
          gl.generateMipmap(gl.TEXTURE_2D);
        } else if (st.mipmapsEnabled) {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          st.mipmapsEnabled = false;
        }

        if (!st.hasTexture) {
          st.hasTexture = true;
          setReady(true);
          onReadyChangeRef.current?.(true);
        }
        st.dirty = true;
      } catch {
        // Ignore transient frame copy errors
      }
    };

    const renderFrame = (now: number) => {
      if (disposed) return;
      rafId = 0;

      const p = propsRef.current;
      // Cap live video DPR at 1.5 for crisp edges and fast GPU fillrate
      const rawDpr = window.devicePixelRatio || 1;
      const dpr = useDesktopCapture ? Math.min(rawDpr, 1.5) : Math.min(rawDpr, 2);
      const W = Math.max(1, Math.round(p.width * dpr));
      const H = Math.max(1, Math.round(p.height * dpr));

      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
        st.dirty = true;
      }

      const frost = Math.min(1, Math.max(0, p.frosting / 100));
      const blurRadius = frost * 10.0;
      const needsMips = blurRadius > 4.5;

      // Sync video upload only when a genuinely new frame arrived (no artificial 40ms lag!)
      const video = st.video;
      const hasVideo = Boolean(video && video.readyState >= 2 && video.videoWidth > 0);
      if (video && hasVideo) {
        const supportsRvfc = typeof (video as HTMLVideoElement & { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback === 'function';
        if (st.videoFramePending || (!supportsRvfc && video.currentTime !== st.lastVideoTime)) {
          st.videoFramePending = false;
          st.lastVideoTime = video.currentTime;
          uploadVideoFrame(video, needsMips);
        }
      }

      // Ensure mipmap filter state matches static image texture if user drags Transparency slider
      if (st.hasTexture && !hasVideo && needsMips !== st.mipmapsEnabled) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        if (needsMips) {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.generateMipmap(gl.TEXTURE_2D);
          st.mipmapsEnabled = true;
        } else {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          st.mipmapsEnabled = false;
        }
        st.dirty = true;
      }

      // BubuOS exponential spring damping for pointer press light
      const glowDiff = st.pressTarget - st.pressStrength;
      let animatingGlow = false;
      if (prefersReducedMotion) {
        st.pressStrength = st.pressTarget;
      } else if (Math.abs(glowDiff) > 0.004) {
        st.pressStrength += glowDiff * 0.2;
        animatingGlow = true;
        st.dirty = true;
      } else if (glowDiff !== 0) {
        st.pressStrength = st.pressTarget;
        st.dirty = true;
      }

      if (st.hasTexture && st.dirty) {
        st.dirty = false;

        // Compute UV rectangle mapping [0..1] over the notch to the exact region behind it
        let u0 = 0;
        let v0 = 0;
        let uScale = 1;
        let vScale = 1;

        if (st.captureBounds && useDesktopCapture) {
          const cb = st.captureBounds;
          const notchScreenX = cb.overlayX + (cb.overlayW - p.width) * 0.5;
          const notchScreenY = cb.overlayY + p.notchOffsetY;
          u0 = (notchScreenX - cb.displayX) / Math.max(cb.displayW, 1);
          v0 = (notchScreenY - cb.displayY) / Math.max(cb.displayH, 1);
          uScale = p.width / Math.max(cb.displayW, 1);
          vScale = p.height / Math.max(cb.displayH, 1);
        } else {
          const sw = p.stageWidth || p.width;
          const sh = p.stageHeight || p.height;
          const texAspect = st.texW / Math.max(st.texH, 1);
          const stageAspect = sw / Math.max(sh, 1);

          let visibleU = 1;
          let visibleV = 1;
          let coverU0 = 0;
          if (stageAspect > texAspect) {
            visibleV = texAspect / stageAspect;
          } else {
            visibleU = stageAspect / texAspect;
            coverU0 = (1 - visibleU) * 0.5;
          }

          const ox = p.notchOffsetX !== undefined ? p.notchOffsetX : (sw - p.width) * 0.5;
          const oy = p.notchOffsetY || 0;
          u0 = coverU0 + (ox / Math.max(sw, 1)) * visibleU;
          v0 = (oy / Math.max(sh, 1)) * visibleV;
          uScale = (p.width / Math.max(sw, 1)) * visibleU;
          vScale = (p.height / Math.max(sh, 1)) * visibleV;
        }

        gl.viewport(0, 0, W, H);
        gl.useProgram(program);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform2f(locs.uSize, W, H);
        gl.uniform1f(locs.uDpr, dpr);
        gl.uniform1f(locs.uTime, (now - t0) * 0.001);
        gl.uniform1f(locs.uCornerR, p.cornerRadius);
        gl.uniform1f(locs.uOpacity, Math.min(1, Math.max(0.25, p.opacity / 100)));
        gl.uniform1f(locs.uFrost, frost);
        gl.uniform4f(locs.uBgRect, u0, v0, uScale, vScale);
        gl.uniform2f(locs.uTexSize, st.texW, st.texH);
        gl.uniform1f(locs.uLowPerf, st.lowPerf ? 1.0 : 0.0);
        gl.uniform4f(
          locs.uPress,
          st.pressStrength,
          st.pressX,
          st.pressY,
          Math.max(p.width * 0.34, 110)
        );
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      // When rVFC drives live video, wake() fires on every real frame instead of busy-looping
      const needFallbackPoll =
        Boolean(video && hasVideo) &&
        typeof (video as HTMLVideoElement & { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback !== 'function';
      if (needFallbackPoll || animatingGlow || st.dirty) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const wake = (immediate = false) => {
      if (disposed) return;
      if (immediate) {
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        renderFrame(performance.now());
        return;
      }
      if (rafId === 0) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };
    st.wake = wake;
    wake();

    return () => {
      disposed = true;
      st.wake = null;
      if (rafId !== 0) cancelAnimationFrame(rafId);
      gl.deleteTexture(tex);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      st.gl = null;
      st.tex = null;
    };
  }, [useDesktopCapture]);

  // Load static backdrop image into GPU texture with mipmaps (for Settings live preview)
  useEffect(() => {
    if (!backdropImageSrc || useDesktopCapture) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const st = stateRef.current;
      const gl = st.gl;
      const tex = st.tex;
      if (!gl || !tex) return;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      try {
        const frost = Math.min(1, Math.max(0, propsRef.current.frosting / 100));
        const needsMips = frost * 10.0 > 4.5;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        st.texAllocated = true;
        if (needsMips) {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.generateMipmap(gl.TEXTURE_2D);
          st.mipmapsEnabled = true;
        } else {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          st.mipmapsEnabled = false;
        }
        st.texW = img.naturalWidth || 1;
        st.texH = img.naturalHeight || 1;
        st.hasTexture = true;
        st.dirty = true;
        setReady(true);
        onReadyChangeRef.current?.(true);
        st.wake?.();
      } catch (err) {
        console.warn('[LiquidGlass] Image texture upload failed:', err);
        onReadyChangeRef.current?.(false);
      }
    };
    img.onerror = () => {
      if (!cancelled) onReadyChangeRef.current?.(false);
    };
    img.src = backdropImageSrc;

    return () => {
      cancelled = true;
    };
  }, [backdropImageSrc, useDesktopCapture]);

  // Real desktop capture in Electron overlay (safe: only active when WDA_EXCLUDEFROMCAPTURE hides us)
  useEffect(() => {
    if (!useDesktopCapture) {
      if (!backdropImageSrc) {
        stateRef.current.hasTexture = false;
        setReady(false);
        onReadyChangeRef.current?.(false);
      }
      return;
    }
    const getCtx = window.electronAPI?.getOverlayCaptureContext;
    if (!getCtx) {
      onReadyChangeRef.current?.(false);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let videoEl: HTMLVideoElement | null = null;
    let rvfcId: number | null = null;

    const refreshBounds = async () => {
      try {
        const ctx = await getCtx();
        if (cancelled || !ctx?.captureExclusion) return null;
        stateRef.current.captureBounds = {
          displayX: ctx.displayBounds.x,
          displayY: ctx.displayBounds.y,
          displayW: ctx.displayBounds.width,
          displayH: ctx.displayBounds.height,
          overlayX: ctx.overlayBounds.x,
          overlayY: ctx.overlayBounds.y,
          overlayW: ctx.overlayBounds.width,
          overlayH: ctx.overlayBounds.height,
        };
        stateRef.current.dirty = true;
        stateRef.current.wake?.();
        return ctx;
      } catch {
        return null;
      }
    };

    const startCapture = async () => {
      const ctx = await refreshBounds();
      if (cancelled || !ctx || !ctx.sourceId || !ctx.captureExclusion) {
        setReady(false);
        onReadyChangeRef.current?.(false);
        return;
      }

      try {
        // Capture at balanced high-refresh resolution (1600px max width keeps edges crisp
        // while cutting per-frame texture upload bandwidth significantly vs full 1080p/4K).
        const maxW = Math.min(1600, Math.round(ctx.displayBounds.width));
        const maxH = Math.min(1000, Math.round((ctx.displayBounds.height / Math.max(ctx.displayBounds.width, 1)) * maxW));
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: ctx.sourceId,
              maxWidth: maxW,
              maxHeight: maxH,
              maxFrameRate: 60,
            },
          } as MediaTrackConstraints,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        videoEl = document.createElement('video');
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.srcObject = stream;
        await videoEl.play().catch(() => {});

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        stateRef.current.video = videoEl;
        stateRef.current.lastVideoTime = -1;
        stateRef.current.videoFramePending = true;
        stateRef.current.wake?.(true);

        // Upload & render synchronously inside requestVideoFrameCallback (eliminates +1 frame RAF lag)
        const rvfcVideo = videoEl as HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: () => void) => number;
          cancelVideoFrameCallback?: (id: number) => void;
        };
        if (typeof rvfcVideo.requestVideoFrameCallback === 'function') {
          const onFrame = () => {
            if (cancelled) return;
            stateRef.current.videoFramePending = true;
            stateRef.current.wake?.(true);
            rvfcId = rvfcVideo.requestVideoFrameCallback?.(onFrame) ?? null;
          };
          rvfcId = rvfcVideo.requestVideoFrameCallback(onFrame);
        }
      } catch (err) {
        console.warn('[LiquidGlass] Live desktop capture unavailable, using optical CSS fallback:', err);
        setReady(false);
        onReadyChangeRef.current?.(false);
      }
    };

    startCapture();

    // Keep screen-mapped refraction bounds synced whenever overlay resizes/moves
    const unsubBounds = window.electronAPI?.onOverlayBoundsChanged?.((bounds) => {
      if (cancelled || !stateRef.current.captureBounds) return;
      stateRef.current.captureBounds = {
        ...stateRef.current.captureBounds,
        overlayX: bounds.x,
        overlayY: bounds.y,
        overlayW: bounds.width,
        overlayH: bounds.height,
      };
      stateRef.current.dirty = true;
      stateRef.current.wake?.();
    });

    return () => {
      cancelled = true;
      unsubBounds?.();
      stateRef.current.video = null;
      if (videoEl) {
        const rvfcVideo = videoEl as HTMLVideoElement & {
          cancelVideoFrameCallback?: (id: number) => void;
        };
        if (rvfcId !== null && typeof rvfcVideo.cancelVideoFrameCallback === 'function') {
          rvfcVideo.cancelVideoFrameCallback(rvfcId);
          rvfcId = null;
        }
        videoEl.pause();
        videoEl.srcObject = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [useDesktopCapture, backdropImageSrc]);

  // Listen for pointer press/move on parent card to drive BubuOS's radial Overlay press light
  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!host) return;

    const onDown = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      const st = stateRef.current;
      st.pressX = e.clientX - r.left;
      st.pressY = e.clientY - r.top;
      st.pressTarget = 1.0;
      st.wake?.();
    };
    const onMove = (e: PointerEvent) => {
      const st = stateRef.current;
      // Only update hover glow when pointer is actually pressed or entering hover
      if (st.pressTarget <= 0.0 && e.buttons === 0) return;
      const r = host.getBoundingClientRect();
      st.pressX = e.clientX - r.left;
      st.pressY = e.clientY - r.top;
      st.dirty = true;
      st.wake?.();
    };
    const onUp = () => {
      stateRef.current.pressTarget = 0.22;
      stateRef.current.wake?.();
    };
    const onLeave = () => {
      stateRef.current.pressTarget = 0.0;
      stateRef.current.wake?.();
    };

    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerup', onUp);
    host.addEventListener('pointerleave', onLeave);
    host.addEventListener('pointercancel', onLeave);
    return () => {
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerup', onUp);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('pointercancel', onLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none select-none ${
        ready ? 'opacity-100' : 'opacity-0'
      } ${className}`}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex: 0,
      }}
    />
  );
};
