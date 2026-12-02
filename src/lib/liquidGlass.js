/**
 * Self-contained WebGL2 real-refracting Liquid Glass effect (no external libraries).
 * Renders a real optical lens with rounded-rectangle SDF, chromatic RGB dispersion,
 * smoothly-tracked specular edge highlights, soft drop shadow, and CSS frosted fallback.
 */

const MAX_SHAPES = 12;

const DEFAULTS = {
  rimWidth: 38,
  bend: 1.4,
  dispersion: 0.22,
  zoom: 1.06,
  highlight: 0.9,
  backgroundImage: null,
  clipToGlass: false,
  glassOpacity: 1.0,
  theme: 'dark',
  colors: null,
};

const THEME_PALETTES = {
  dark: {
    base: [0.025, 0.028, 0.038],
    glow: [0.46, 0.50, 0.60],
    gridIntensity: 0.06,
    shadowOpacity: 0.52,
    tint: [0.90, 0.94, 1.00],
    tintMix: 0.05,
    lift: 0.03,
  },
  light: {
    base: [0.80, 0.82, 0.86],
    glow: [0.96, 0.97, 0.99],
    gridIntensity: 0.035,
    shadowOpacity: 0.22,
    tint: [1.0, 1.0, 1.0],
    tintMix: 0.16,
    lift: 0.04,
  },
};

const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

out vec4 outColor;

uniform vec2 u_resolution;
uniform float u_dpr;
uniform float u_time;
uniform vec2 u_pointer;
uniform int u_count;
uniform vec4 u_shapes[${MAX_SHAPES}];
uniform float u_radii[${MAX_SHAPES}];

uniform float u_rimWidth;
uniform float u_bend;
uniform float u_dispersion;
uniform float u_zoom;
uniform float u_highlight;
uniform int u_clipToGlass;
uniform float u_glassOpacity;

uniform vec3 u_bgBase;
uniform vec3 u_bgGlow;
uniform float u_gridIntensity;
uniform vec3 u_glassTint;
uniform float u_tintMix;
uniform float u_lift;
uniform float u_shadowOpacity;

uniform int u_hasImage;
uniform sampler2D u_image;
uniform vec2 u_imageSize;

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 evalProceduralBg(vec2 p) {
  vec2 u = p / 620.0;
  float t = u_time * 0.12;
  float g = sin(u.x * 1.9 + t * 2.0) * sin(u.y * 1.5 - t * 1.6)
          + 0.8 * sin(u.x * 0.9 - u.y * 1.3 + t * 1.2)
          + 0.6 * sin(u.y * 2.3 + u.x * 0.7 - t);
  g = smoothstep(0.2, 2.0, g);
  vec3 c = mix(u_bgBase, u_bgGlow, g * g * 0.65);

  vec2 f = fract(p / 64.0);
  vec2 d = min(f, 1.0 - f) * 64.0;
  c += (1.0 - smoothstep(0.0, 1.4, min(d.x, d.y))) * u_gridIntensity;
  return clamp(c, 0.0, 1.0);
}

vec3 sampleBackground(vec2 cssPos, vec2 areaCss) {
  if (u_hasImage == 1) {
    vec2 scale = vec2(areaCss.x / max(u_imageSize.x, 1.0), areaCss.y / max(u_imageSize.y, 1.0));
    float cover = max(scale.x, scale.y);
    vec2 drawnSize = u_imageSize * cover;
    vec2 uv = (cssPos - (areaCss - drawnSize) * 0.5) / drawnSize;
    uv = clamp(uv, 0.001, 0.999);
    return texture(u_image, uv).rgb;
  }
  return evalProceduralBg(cssPos);
}

vec2 calcRoundedNormal(vec2 p, vec2 b, float r) {
  float eps = 1.5;
  float dx = sdRoundedBox(p + vec2(eps, 0.0), b, r) - sdRoundedBox(p - vec2(eps, 0.0), b, r);
  float dy = sdRoundedBox(p + vec2(0.0, eps), b, r) - sdRoundedBox(p - vec2(0.0, eps), b, r);
  return normalize(vec2(dx, dy) + vec2(1e-5));
}

void main() {
  vec2 areaCss = u_resolution / max(u_dpr, 0.001);
  vec2 p = vec2(gl_FragCoord.x, u_resolution.y - gl_FragCoord.y) / max(u_dpr, 0.001);

  float best = 1e6;
  int bi = -1;
  vec2 bestCenter = vec2(0.0);
  vec2 bestHalf = vec2(1.0);
  float bestRadius = 0.0;
  float sh = 0.0;

  for (int i = 0; i < ${MAX_SHAPES}; i++) {
    if (i >= u_count) break;
    vec4 R = u_shapes[i];
    float r = clamp(u_radii[i], 0.0, min(R.z, R.w));
    float d = sdRoundedBox(p - R.xy, R.zw, r);
    if (d < best) {
      best = d;
      bi = i;
      bestCenter = R.xy;
      bestHalf = R.zw;
      bestRadius = r;
    }
    float ds = sdRoundedBox(p - vec2(0.0, 10.0) - R.xy, R.zw, r);
    sh = max(sh, 1.0 - smoothstep(-6.0, 26.0, ds));
  }

  float shadowAlpha = sh * u_shadowOpacity;
  vec3 base = vec3(0.0);
  if (u_clipToGlass == 0) {
    base = sampleBackground(p, areaCss) * (1.0 - shadowAlpha);
  }

  if (bi < 0 || best > 1.0) {
    if (u_clipToGlass == 1) {
      outColor = vec4(0.0, 0.0, 0.0, shadowAlpha);
      return;
    }
    outColor = vec4(base, 1.0);
    return;
  }

  float di = max(-best, 0.0);
  float t = clamp(di / max(u_rimWidth, 0.001), 0.0, 1.0);
  float u1 = 1.0 - t;
  float m = 1.0 - sqrt(max(1.0 - u1 * u1, 0.0));

  float r2 = min(bestRadius + u_rimWidth * 0.4, min(bestHalf.x, bestHalf.y));
  vec2 n = calcRoundedNormal(p - bestCenter, bestHalf, r2);

  vec2 lp = (p - bestCenter) / max(u_zoom, 0.01);
  vec2 off = -n * m * u_rimWidth * u_bend;

  float colR = sampleBackground(bestCenter + lp + off * (1.0 - u_dispersion), areaCss).r;
  float colG = sampleBackground(bestCenter + lp + off, areaCss).g;
  float colB = sampleBackground(bestCenter + lp + off * (1.0 + u_dispersion), areaCss).b;
  vec3 col = vec3(colR, colG, colB);

  col = col * 0.92 + u_lift;
  col = mix(col, u_glassTint, u_tintMix);
  col -= max(col - 0.58, 0.0) * 0.7;

  vec2 ld = (u_pointer - bestCenter) / (length(u_pointer - bestCenter) + 1e-5);
  float line = 1.0 - smoothstep(0.0, 2.5, di);
  float hl = line * (pow(max(dot(n, ld), 0.0), 5.0) + 0.3 * pow(max(dot(n, -ld), 0.0), 5.0)) * u_highlight;
  hl += m * m * 0.05 * max(dot(n, ld), 0.0);
  col = clamp(col + hl, 0.0, 1.0);

  float edgeMix = clamp(0.5 - best, 0.0, 1.0);

  if (u_clipToGlass == 1) {
    float bodyAlpha = edgeMix * u_glassOpacity;
    float combinedAlpha = max(bodyAlpha, shadowAlpha * (1.0 - edgeMix));
    vec3 finalRgb = mix(vec3(0.0), col * u_glassOpacity, edgeMix);
    outColor = vec4(finalRgb, combinedAlpha);
    return;
  }

  outColor = vec4(mix(base, col, edgeMix), 1.0);
}
`;

function resolveBorderRadiusPx(el, width, height) {
  const cs = window.getComputedStyle(el);
  const raw = (cs.borderTopLeftRadius || '0px').split(/\s+/)[0];
  const minDim = Math.min(width, height);
  if (!raw) return 0;
  if (raw.endsWith('%')) {
    const pct = parseFloat(raw);
    return Number.isFinite(pct) ? Math.min(minDim * 0.5, (pct / 100) * width) : 0;
  }
  const px = parseFloat(raw);
  return Number.isFinite(px) ? Math.min(minDim * 0.5, px) : 0;
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl, vsSource, fsSource) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

export function createLiquidGlass(area, initialOptions = {}) {
  if (!area || typeof window === 'undefined') {
    return { set() {}, refresh() {}, destroy() {} };
  }

  let opts = { ...DEFAULTS, ...initialOptions };
  let destroyed = false;

  const prevAreaPos = area.style.position;
  const prevAreaIsolation = area.style.isolation;
  const computedPos = window.getComputedStyle(area).position;
  if (computedPos === 'static') {
    area.style.position = 'relative';
  }
  area.style.isolation = 'isolate';

  const getGlassElements = () => Array.from(area.querySelectorAll('[data-glass]')).slice(0, MAX_SHAPES);

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;display:block';
  area.prepend(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });

  const fallbackSavedStyles = new Map();
  const applyFallback = () => {
    canvas.remove();
    getGlassElements().forEach((el) => {
      if (!fallbackSavedStyles.has(el)) {
        fallbackSavedStyles.set(el, {
          background: el.style.background,
          backdropFilter: el.style.backdropFilter,
          webkitBackdropFilter: el.style.WebkitBackdropFilter,
          boxShadow: el.style.boxShadow,
        });
      }
      el.style.background = 'rgba(255, 255, 255, 0.08)';
      el.style.backdropFilter = 'blur(18px) saturate(1.6)';
      el.style.WebkitBackdropFilter = 'blur(18px) saturate(1.6)';
      el.style.boxShadow = 'inset 0 0 0 1px rgba(255, 255, 255, 0.18)';
    });
  };

  if (!gl) {
    applyFallback();
    return {
      set(nextOpts = {}) {
        opts = { ...opts, ...nextOpts };
      },
      refresh() {
        applyFallback();
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        fallbackSavedStyles.forEach((prev, el) => {
          el.style.background = prev.background;
          el.style.backdropFilter = prev.backdropFilter;
          el.style.WebkitBackdropFilter = prev.webkitBackdropFilter;
          el.style.boxShadow = prev.boxShadow;
        });
        fallbackSavedStyles.clear();
        area.style.position = prevAreaPos;
        area.style.isolation = prevAreaIsolation;
      },
    };
  }

  const program = createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
  if (!program) {
    applyFallback();
    return { set() {}, refresh() {}, destroy() {} };
  }

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const locs = {
    resolution: gl.getUniformLocation(program, 'u_resolution'),
    dpr: gl.getUniformLocation(program, 'u_dpr'),
    time: gl.getUniformLocation(program, 'u_time'),
    pointer: gl.getUniformLocation(program, 'u_pointer'),
    count: gl.getUniformLocation(program, 'u_count'),
    shapes: gl.getUniformLocation(program, 'u_shapes[0]'),
    radii: gl.getUniformLocation(program, 'u_radii[0]'),
    rimWidth: gl.getUniformLocation(program, 'u_rimWidth'),
    bend: gl.getUniformLocation(program, 'u_bend'),
    dispersion: gl.getUniformLocation(program, 'u_dispersion'),
    zoom: gl.getUniformLocation(program, 'u_zoom'),
    highlight: gl.getUniformLocation(program, 'u_highlight'),
    clipToGlass: gl.getUniformLocation(program, 'u_clipToGlass'),
    glassOpacity: gl.getUniformLocation(program, 'u_glassOpacity'),
    bgBase: gl.getUniformLocation(program, 'u_bgBase'),
    bgGlow: gl.getUniformLocation(program, 'u_bgGlow'),
    gridIntensity: gl.getUniformLocation(program, 'u_gridIntensity'),
    glassTint: gl.getUniformLocation(program, 'u_glassTint'),
    tintMix: gl.getUniformLocation(program, 'u_tintMix'),
    lift: gl.getUniformLocation(program, 'u_lift'),
    shadowOpacity: gl.getUniformLocation(program, 'u_shadowOpacity'),
    hasImage: gl.getUniformLocation(program, 'u_hasImage'),
    image: gl.getUniformLocation(program, 'u_image'),
    imageSize: gl.getUniformLocation(program, 'u_imageSize'),
  };

  let bgTexture = null;
  let imageWidth = 1;
  let imageHeight = 1;
  let imageLoaded = false;

  const loadBgImage = (url) => {
    imageLoaded = false;
    if (!url) {
      if (bgTexture) {
        gl.deleteTexture(bgTexture);
        bgTexture = null;
      }
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (destroyed) return;
      if (!bgTexture) bgTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, bgTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      imageWidth = img.naturalWidth || 1;
      imageHeight = img.naturalHeight || 1;
      imageLoaded = true;
      needsDraw = true;
      scheduleLoop();
    };
    img.src = url;
  };

  if (opts.backgroundImage) {
    loadBgImage(opts.backgroundImage);
  }

  const shapeBuffer = new Float32Array(MAX_SHAPES * 4);
  const radiiBuffer = new Float32Array(MAX_SHAPES);
  const transparentBackup = new WeakMap();

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = motionQuery.matches;
  let isInView = true;
  let isTabVisible = document.visibilityState !== 'hidden';
  let needsDraw = true;
  let rafId = 0;
  let lastSig = '';
  let startTime = performance.now();

  const lightCurr = { x: 0, y: -200 };
  const lightTarget = { x: 0, y: -200 };
  let pointerInitialized = false;

  const ensureTransparentGlass = (els) => {
    els.forEach((el) => {
      if (!transparentBackup.has(el)) {
        transparentBackup.set(el, el.style.backgroundColor);
      }
      if (el.style.backgroundColor !== 'transparent') {
        el.style.backgroundColor = 'transparent';
      }
    });
  };

  const drawFrame = (now) => {
    rafId = 0;
    if (destroyed || !isInView || !isTabVisible) return;

    const areaRect = area.getBoundingClientRect();
    if (areaRect.width < 1 || areaRect.height < 1) return;

    if (!pointerInitialized) {
      lightCurr.x = lightTarget.x = areaRect.width * 0.3;
      lightCurr.y = lightTarget.y = -200;
      pointerInitialized = true;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const targetW = Math.max(1, Math.round(areaRect.width * dpr));
    const targetH = Math.max(1, Math.round(areaRect.height * dpr));
    let resized = false;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      gl.viewport(0, 0, targetW, targetH);
      resized = true;
    }

    const glassEls = getGlassElements();
    ensureTransparentGlass(glassEls);

    const count = Math.min(glassEls.length, MAX_SHAPES);
    let sig = `${count}|${targetW}x${targetH}`;
    for (let i = 0; i < count; i++) {
      const el = glassEls[i];
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const cx = r.left - areaRect.left + r.width * 0.5;
      const cy = r.top - areaRect.top + r.height * 0.5;
      const hw = r.width * 0.5;
      const hh = r.height * 0.5;
      const br = resolveBorderRadiusPx(el, r.width, r.height);

      shapeBuffer[i * 4] = cx;
      shapeBuffer[i * 4 + 1] = cy;
      shapeBuffer[i * 4 + 2] = hw;
      shapeBuffer[i * 4 + 3] = hh;
      radiiBuffer[i] = br;
      sig += `|${cx.toFixed(1)},${cy.toFixed(1)},${hw.toFixed(1)},${hh.toFixed(1)},${br.toFixed(1)}`;
    }

    lightCurr.x += (lightTarget.x - lightCurr.x) * 0.12;
    lightCurr.y += (lightTarget.y - lightCurr.y) * 0.12;
    const pointerSettled =
      Math.abs(lightTarget.x - lightCurr.x) < 0.15 &&
      Math.abs(lightTarget.y - lightCurr.y) < 0.15;

    sig += `|${lightCurr.x.toFixed(1)},${lightCurr.y.toFixed(1)}`;

    const isStaticBg = imageLoaded || reducedMotion;
    if (isStaticBg && !needsDraw && !resized && pointerSettled && sig === lastSig) {
      return;
    }

    lastSig = sig;
    needsDraw = false;

    const palette = {
      ...(THEME_PALETTES[opts.theme === 'light' ? 'light' : 'dark']),
      ...(opts.colors || {}),
    };

    const elapsed = reducedMotion ? 0 : (now - startTime) * 0.001;

    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.uniform2f(locs.resolution, targetW, targetH);
    gl.uniform1f(locs.dpr, dpr);
    gl.uniform1f(locs.time, elapsed);
    gl.uniform2f(locs.pointer, lightCurr.x, lightCurr.y);
    gl.uniform1i(locs.count, count);
    gl.uniform4fv(locs.shapes, shapeBuffer);
    gl.uniform1fv(locs.radii, radiiBuffer);

    gl.uniform1f(locs.rimWidth, opts.rimWidth);
    gl.uniform1f(locs.bend, opts.bend);
    gl.uniform1f(locs.dispersion, opts.dispersion);
    gl.uniform1f(locs.zoom, opts.zoom);
    gl.uniform1f(locs.highlight, opts.highlight);
    gl.uniform1i(locs.clipToGlass, opts.clipToGlass ? 1 : 0);
    gl.uniform1f(locs.glassOpacity, opts.glassOpacity);

    gl.uniform3fv(locs.bgBase, palette.base);
    gl.uniform3fv(locs.bgGlow, palette.glow);
    gl.uniform1f(locs.gridIntensity, palette.gridIntensity);
    gl.uniform3fv(locs.glassTint, palette.tint);
    gl.uniform1f(locs.tintMix, palette.tintMix);
    gl.uniform1f(locs.lift, palette.lift);
    gl.uniform1f(locs.shadowOpacity, palette.shadowOpacity);

    gl.uniform1i(locs.hasImage, imageLoaded ? 1 : 0);
    if (imageLoaded && bgTexture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bgTexture);
      gl.uniform1i(locs.image, 0);
      gl.uniform2f(locs.imageSize, imageWidth, imageHeight);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    if (!isStaticBg || !pointerSettled) {
      scheduleLoop();
    }
  };

  function scheduleLoop() {
    if (destroyed || !isInView || !isTabVisible || rafId) return;
    rafId = window.requestAnimationFrame(drawFrame);
  }

  const onPointerMove = (e) => {
    const r = area.getBoundingClientRect();
    lightTarget.x = e.clientX - r.left;
    lightTarget.y = e.clientY - r.top;
    needsDraw = true;
    scheduleLoop();
  };

  const onScrollOrResize = () => {
    needsDraw = true;
    scheduleLoop();
  };

  const onVisibilityChange = () => {
    isTabVisible = document.visibilityState !== 'hidden';
    if (isTabVisible) {
      needsDraw = true;
      scheduleLoop();
    } else if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const onMotionChange = (e) => {
    reducedMotion = e.matches;
    needsDraw = true;
    scheduleLoop();
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('resize', onScrollOrResize, { passive: true });
  window.addEventListener('scroll', onScrollOrResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  motionQuery.addEventListener('change', onMotionChange);

  let io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(
      (entries) => {
        isInView = entries.some((entry) => entry.isIntersecting);
        if (isInView) {
          needsDraw = true;
          scheduleLoop();
        } else if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { threshold: 0 }
    );
    io.observe(area);
  }

  let ro = null;
  if ('ResizeObserver' in window) {
    ro = new ResizeObserver(() => {
      needsDraw = true;
      scheduleLoop();
    });
    ro.observe(area);
  }

  scheduleLoop();

  return {
    set(nextOpts = {}) {
      if (destroyed) return;
      const prevImg = opts.backgroundImage;
      opts = { ...opts, ...nextOpts };
      if (nextOpts.backgroundImage !== undefined && nextOpts.backgroundImage !== prevImg) {
        loadBgImage(opts.backgroundImage);
      }
      needsDraw = true;
      scheduleLoop();
    },
    refresh() {
      if (destroyed) return;
      needsDraw = true;
      scheduleLoop();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      motionQuery.removeEventListener('change', onMotionChange);
      if (io) io.disconnect();
      if (ro) ro.disconnect();
      getGlassElements().forEach((el) => {
        if (transparentBackup.has(el)) {
          el.style.backgroundColor = transparentBackup.get(el) || '';
        }
      });
      if (bgTexture) gl.deleteTexture(bgTexture);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      canvas.remove();
      area.style.position = prevAreaPos;
      area.style.isolation = prevAreaIsolation;
      const loseCtx = gl.getExtension('WEBGL_lose_context');
      if (loseCtx) loseCtx.loseContext();
    },
  };
}

export default createLiquidGlass;
