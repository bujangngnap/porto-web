/**
 * Self-contained WebGL2 real-refracting Liquid Glass effect (no external libraries).
 * Renders background pixels into a behind-area WebGL2 canvas and bends light around
 * up to 12 `[data-glass]` elements using rounded-rectangle SDF lens optics.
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
    base: [0.04, 0.065, 0.14],
    glow1: [0.18, 0.45, 0.98],
    glow2: [0.55, 0.28, 0.96],
    glow3: [0.16, 0.78, 0.95],
    shadowOpacity: 0.42,
    tint: [0.08, 0.13, 0.28],
    tintMix: 0.12,
  },
  light: {
    base: [0.76, 0.82, 0.93],
    glow1: [0.36, 0.62, 0.98],
    glow2: [0.68, 0.58, 0.96],
    glow3: [0.96, 0.98, 1.00],
    shadowOpacity: 0.22,
    tint: [0.95, 0.97, 1.00],
    tintMix: 0.18,
  },
};

const VERTEX_SHADER = `#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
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
uniform vec3 u_bgGlow1;
uniform vec3 u_bgGlow2;
uniform vec3 u_bgGlow3;
uniform vec3 u_glassTint;
uniform float u_tintMix;
uniform float u_shadowOpacity;

uniform int u_hasImage;
uniform sampler2D u_image;
uniform vec2 u_imageSize;

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 evalProceduralBg(vec2 cssPos, vec2 areaCss, float t) {
  vec2 uv = cssPos / max(areaCss, vec2(1.0));
  vec2 c1 = vec2(0.22 + 0.18 * sin(t * 0.55), 0.35 + 0.24 * cos(t * 0.42));
  vec2 c2 = vec2(0.78 + 0.16 * cos(t * 0.48), 0.60 + 0.22 * sin(t * 0.61));
  vec2 c3 = vec2(0.50 + 0.26 * sin(t * 0.33 + 1.4), 0.48 + 0.20 * cos(t * 0.51));

  float aspect = clamp(areaCss.x / max(areaCss.y, 1.0), 0.5, 4.5);
  vec2 d1 = (uv - c1) * vec2(aspect, 1.0);
  vec2 d2 = (uv - c2) * vec2(aspect, 1.0);
  vec2 d3 = (uv - c3) * vec2(aspect, 1.0);

  float g1 = exp(-dot(d1, d1) * 1.15);
  float g2 = exp(-dot(d2, d2) * 1.35);
  float g3 = exp(-dot(d3, d3) * 0.95);
  float ribbon = 0.5 + 0.5 * sin(uv.x * 5.8 + uv.y * 2.1 - t * 0.65);

  vec3 col = u_bgBase;
  col = mix(col, u_bgGlow1, clamp(g1 * 0.85, 0.0, 1.0));
  col = mix(col, u_bgGlow2, clamp(g2 * 0.72, 0.0, 1.0));
  col += u_bgGlow3 * (g3 * 0.34 + ribbon * 0.14);
  return clamp(col, 0.0, 1.0);
}

vec3 sampleBackground(vec2 cssPos, vec2 areaCss, float t) {
  if (u_hasImage == 1) {
    vec2 scale = vec2(areaCss.x / max(u_imageSize.x, 1.0), areaCss.y / max(u_imageSize.y, 1.0));
    float cover = max(scale.x, scale.y);
    vec2 drawnSize = u_imageSize * cover;
    vec2 uv = (cssPos - (areaCss - drawnSize) * 0.5) / drawnSize;
    uv = clamp(uv, 0.001, 0.999);
    return texture(u_image, uv).rgb;
  }
  return evalProceduralBg(cssPos, areaCss, t);
}

vec2 calcRoundedNormal(vec2 p, vec2 b, float r) {
  float eps = 1.0;
  float dx = sdRoundedBox(p + vec2(eps, 0.0), b, r) - sdRoundedBox(p - vec2(eps, 0.0), b, r);
  float dy = sdRoundedBox(p + vec2(0.0, eps), b, r) - sdRoundedBox(p - vec2(0.0, eps), b, r);
  return normalize(vec2(dx, dy) + vec2(1e-5));
}

void main() {
  vec2 areaCss = u_resolution / max(u_dpr, 0.001);
  vec2 fragCss = vec2(gl_FragCoord.x, u_resolution.y - gl_FragCoord.y) / max(u_dpr, 0.001);

  float minD = 1e6;
  vec2 bestCenter = vec2(0.0);
  vec2 bestHalf = vec2(1.0);
  float bestRadius = 0.0;
  float shadowMask = 0.0;

  for (int i = 0; i < ${MAX_SHAPES}; i++) {
    if (i >= u_count) break;
    vec4 s = u_shapes[i];
    float r = clamp(u_radii[i], 0.0, min(s.z, s.w));
    float d = sdRoundedBox(fragCss - s.xy, s.zw, r);
    if (d < minD) {
      minD = d;
      bestCenter = s.xy;
      bestHalf = s.zw;
      bestRadius = r;
    }
    float dShadow = sdRoundedBox(fragCss - (s.xy + vec2(0.0, 5.0)), s.zw + vec2(2.0, 1.0), r);
    float sAmt = smoothstep(14.0, -2.0, dShadow) * u_shadowOpacity;
    shadowMask = max(shadowMask, sAmt);
  }

  vec3 bg = vec3(0.0);
  if (u_clipToGlass == 0) {
    bg = sampleBackground(fragCss, areaCss, u_time);
    bg *= (1.0 - shadowMask * 0.72);
  }

  float edgeAlpha = u_count > 0 ? smoothstep(0.5, -0.5, minD) : 0.0;

  if (edgeAlpha > 0.001 && u_count > 0) {
    float distIn = max(-minD, 0.0);
    float t = clamp(distIn / max(u_rimWidth, 0.001), 0.0, 1.0);
    float omt = 1.0 - t;
    float m = 1.0 - sqrt(max(1.0 - omt * omt, 0.0));

    float smoothR = min(min(bestHalf.x, bestHalf.y), bestRadius + u_rimWidth * 0.25);
    vec2 localPos = fragCss - bestCenter;
    vec2 n = calcRoundedNormal(localPos, bestHalf, smoothR);

    vec2 magnifiedPos = bestCenter + localPos / max(u_zoom, 0.01);
    vec2 bendVec = -n * m * u_rimWidth * u_bend;

    float colR = sampleBackground(magnifiedPos + bendVec * (1.0 - u_dispersion), areaCss, u_time).r;
    float colG = sampleBackground(magnifiedPos + bendVec, areaCss, u_time).g;
    float colB = sampleBackground(magnifiedPos + bendVec * (1.0 + u_dispersion), areaCss, u_time).b;
    vec3 glassCol = vec3(colR, colG, colB);

    // Subtle glass tint
    glassCol = mix(glassCol, u_glassTint, u_tintMix);

    // Directional edge highlight facing pointer light + softer opposite rim
    vec2 lightDir = normalize(u_pointer - fragCss + vec2(1e-4));
    float rimMask = exp(-distIn * 0.20) * (1.0 - smoothstep(0.0, 8.0, distIn) * 0.35);
    float primaryRim = pow(max(dot(n, lightDir), 0.0), 5.0);
    float oppositeRim = pow(max(dot(n, -lightDir), 0.0), 5.0) * 0.30;
    glassCol += vec3(1.0) * (primaryRim + oppositeRim) * rimMask * u_highlight * 0.85;

    // Hairline glass edge sheen
    float hairline = smoothstep(2.2, 0.0, distIn) * 0.22 * u_highlight;
    glassCol += vec3(1.0) * hairline;

    // Tame overly bright spots inside the glass so overlaid text remains legible
    glassCol -= max(glassCol - 0.58, 0.0) * 0.7;
    glassCol = clamp(glassCol, 0.0, 1.0);

    if (u_clipToGlass == 1) {
      float bodyAlpha = edgeAlpha * u_glassOpacity;
      float combinedAlpha = max(bodyAlpha, shadowMask * (1.0 - edgeAlpha));
      vec3 shadowRgb = vec3(0.0);
      vec3 finalRgb = mix(shadowRgb, glassCol * u_glassOpacity, edgeAlpha);
      outColor = vec4(finalRgb, combinedAlpha);
      return;
    }

    vec3 outRgb = mix(bg, glassCol, edgeAlpha);
    outColor = vec4(outRgb, 1.0);
    return;
  }

  if (u_clipToGlass == 1) {
    // Only render the soft shadow directly beneath shapes; stay transparent outside
    outColor = vec4(0.0, 0.0, 0.0, shadowMask);
    return;
  }

  outColor = vec4(bg, 1.0);
}
`;

function resolveBorderRadiusPx(el, width, height) {
  const cs = window.getComputedStyle(el);
  const raw = (cs.borderTopLeftRadius || '0px').split(/\s+/)[0];
  const minDim = Math.min(width, height);
  if (!raw) return 0;
  if (raw.endsWith('%')) {
    const pct = parseFloat(raw);
    return Number.isFinite(pct) ? Math.min(minDim * 0.5, (pct / 100) * minDim) : 0;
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
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.zIndex = '-1';
  canvas.style.pointerEvents = 'none';
  area.prepend(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });

  // Fallback when WebGL2 is unavailable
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
      el.style.boxShadow = 'inset 0 0 0 1px rgba(255, 255, 255, 0.24), 0 8px 24px rgba(0, 0, 0, 0.2)';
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
  const quadBuf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );
  const posLoc = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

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
    bgGlow1: gl.getUniformLocation(program, 'u_bgGlow1'),
    bgGlow2: gl.getUniformLocation(program, 'u_bgGlow2'),
    bgGlow3: gl.getUniformLocation(program, 'u_bgGlow3'),
    glassTint: gl.getUniformLocation(program, 'u_glassTint'),
    tintMix: gl.getUniformLocation(program, 'u_tintMix'),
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
  let lastShapeSig = '';
  let lastPointerSig = '';
  let startTime = performance.now();

  let pointerClientX = null;
  let pointerClientY = null;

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
    if (areaRect.width < 1 || areaRect.height < 1) {
      return;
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
    let shapeSig = `${count}|${targetW}x${targetH}`;
    for (let i = 0; i < count; i++) {
      const el = glassEls[i];
      const r = el.getBoundingClientRect();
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
      shapeSig += `|${cx.toFixed(1)},${cy.toFixed(1)},${hw.toFixed(1)},${hh.toFixed(1)},${br.toFixed(1)}`;
    }

    const ptrX = pointerClientX === null ? areaRect.width * 0.25 : pointerClientX - areaRect.left;
    const ptrY = pointerClientY === null ? -24 : pointerClientY - areaRect.top;
    const pointerSig = `${ptrX.toFixed(1)},${ptrY.toFixed(1)}`;

    const isStaticBg = imageLoaded || reducedMotion;
    if (isStaticBg && !needsDraw && !resized && shapeSig === lastShapeSig && pointerSig === lastPointerSig) {
      return;
    }

    lastShapeSig = shapeSig;
    lastPointerSig = pointerSig;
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
    gl.uniform2f(locs.pointer, ptrX, ptrY);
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
    gl.uniform3fv(locs.bgGlow1, palette.glow1);
    gl.uniform3fv(locs.bgGlow2, palette.glow2);
    gl.uniform3fv(locs.bgGlow3, palette.glow3);
    gl.uniform3fv(locs.glassTint, palette.tint);
    gl.uniform1f(locs.tintMix, palette.tintMix);
    gl.uniform1f(locs.shadowOpacity, palette.shadowOpacity);

    gl.uniform1i(locs.hasImage, imageLoaded ? 1 : 0);
    if (imageLoaded && bgTexture) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bgTexture);
      gl.uniform1i(locs.image, 0);
      gl.uniform2f(locs.imageSize, imageWidth, imageHeight);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);

    if (!isStaticBg) {
      scheduleLoop();
    }
  };

  function scheduleLoop() {
    if (destroyed || !isInView || !isTabVisible || rafId) return;
    rafId = window.requestAnimationFrame(drawFrame);
  }

  const onPointerMove = (e) => {
    pointerClientX = e.clientX;
    pointerClientY = e.clientY;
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
      gl.deleteBuffer(quadBuf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      canvas.remove();
      area.style.position = prevAreaPos;
      area.style.isolation = prevAreaIsolation;
    },
  };
}

export default createLiquidGlass;
