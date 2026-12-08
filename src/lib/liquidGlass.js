// liquidGlass.js — Self-contained WebGL2 refracting glass, zero external libraries.
// API: createLiquidGlass(areaEl, options) -> { set(options), refresh(), destroy() }

const MAX = 12;

const FALLBACK_CSS =
  '[data-glass]{background:rgba(255,255,255,.08)!important;-webkit-backdrop-filter:blur(18px) saturate(1.6)!important;backdrop-filter:blur(18px) saturate(1.6)!important;box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)!important}';

const ACTIVE_CSS =
  '[data-glass]{background:transparent!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;box-shadow:none!important;border-color:transparent!important}';

export function createLiquidGlass(area, opts) {
  const o = Object.assign(
    {
      rimWidth: 38,
      bend: 1.4,
      dispersion: 0.22,
      zoom: 1.06,
      highlight: 0.9,
      image: null,
      imageOffsetY: 0,
      imagePositionY: 0.5,
      viewportAligned: false,
      clipToGlass: false,
    },
    opts || {}
  );

  if (!area || typeof window === 'undefined') {
    return { set() {}, refresh() {}, destroy() {} };
  }

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');

  const gl = canvas.getContext('webgl2', {
    alpha: Boolean(o.clipToGlass),
    antialias: false,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });

  const st = document.createElement('style');
  const prevPos = area.style.position;
  const prevIso = area.style.isolation;
  if (window.getComputedStyle(area).position === 'static') {
    area.style.position = 'relative';
  }
  area.style.isolation = 'isolate';
  document.head.appendChild(st);

  const noop = {
    set() {},
    refresh() {},
    destroy() {
      st.remove();
      canvas.remove();
      area.style.position = prevPos;
      area.style.isolation = prevIso;
    },
  };

  if (!gl) {
    st.textContent = FALLBACK_CSS;
    return noop;
  }

  st.textContent = ACTIVE_CSS;
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;display:block';
  area.prepend(canvas);

  const VS = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const FS = `#version 300 es
precision highp float;

uniform vec2 uRes, uLight, uAreaOrigin, uViewport;
uniform float uDpr, uTime, uRim, uBend, uDisp, uZoom, uHi, uHasImg, uImgA, uImgOff, uImgPosY, uClip;
uniform int uN;
uniform vec4 uRect[${MAX}];
uniform float uRad[${MAX}];
uniform sampler2D uTex;

out vec4 o;

vec3 bg(vec2 p) {
  if (uHasImg > 0.5) {
    vec2 boxSize = (uViewport.x > 1.0 && uViewport.y > 1.0) ? uViewport : uRes;
    vec2 samplePos = ((uViewport.x > 1.0 && uViewport.y > 1.0) ? (p + uAreaOrigin) : p) - vec2(0.0, uImgOff);
    vec2 u = samplePos / boxSize;
    float ra = boxSize.x / max(boxSize.y, 1.0);
    if (ra > uImgA) {
      float scaleH = ra / max(uImgA, 0.001);
      u.y = (u.y - uImgPosY) / scaleH + uImgPosY;
    } else {
      float scaleW = uImgA / max(ra, 0.001);
      u.x = (u.x - 0.5) / scaleW + 0.5;
    }
    u = clamp(u, 0.001, 0.999);
    return texture(uTex, u).rgb;
  }

  // Animated soft-colour glow when no image or canvas source is set
  vec2 uv = p / max(uRes, vec2(1.0));
  float t = uTime * 0.25;
  vec2 c1 = vec2(0.28 + 0.18 * sin(t * 0.9), 0.35 + 0.16 * cos(t * 0.7));
  vec2 c2 = vec2(0.72 + 0.16 * cos(t * 0.8), 0.60 + 0.18 * sin(t * 1.1));
  vec2 c3 = vec2(0.50 + 0.22 * sin(t * 0.6 + 2.0), 0.50 + 0.20 * cos(t * 0.5 + 1.0));

  float g1 = exp(-dot(uv - c1, uv - c1) * 7.5);
  float g2 = exp(-dot(uv - c2, uv - c2) * 7.5);
  float g3 = exp(-dot(uv - c3, uv - c3) * 6.0);

  vec3 glow = vec3(0.03, 0.04, 0.07);
  glow += vec3(0.14, 0.36, 0.92) * g1 * 0.85;
  glow += vec3(0.48, 0.22, 0.88) * g2 * 0.75;
  glow += vec3(0.08, 0.68, 0.82) * g3 * 0.65;
  return clamp(glow, 0.0, 1.0);
}

float sdr(vec2 p, vec2 c, vec2 h, float r) {
  vec2 q = abs(p - c) - h + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 shadeGlass(vec2 p, vec4 R, float rad, float d, bool isInner, bool hasParent) {
  vec2 c = R.xy;
  float rim = isInner ? min(uRim, min(R.z, R.w) * 1.35) : min(uRim, min(R.z, R.w) * 1.85);
  float di = max(-d, 0.0);
  float t = clamp(di / max(rim, 0.001), 0.0, 1.0);
  float u1 = 1.0 - t;
  float m = 1.0 - sqrt(max(1.0 - u1 * u1, 0.0));

  // Rounder SDF copy for smooth corner bending gradients
  float r2 = min(rad + rim * 0.4, min(R.z, R.w));
  vec2 e = vec2(1.5, 0.0);
  vec2 n = vec2(
    sdr(p + e.xy, c, R.zw, r2) - sdr(p - e.xy, c, R.zw, r2),
    sdr(p + e.yx, c, R.zw, r2) - sdr(p - e.yx, c, R.zw, r2)
  );
  n /= (length(n) + 1e-5);

  float zoomAmt = isInner ? (uZoom + 0.04) : uZoom;
  float bendAmt = isInner ? (uBend * 1.1) : uBend;
  vec2 lp = (p - c) / zoomAmt;
  vec2 off = -n * m * rim * bendAmt;

  // RGB chromatic dispersion
  vec3 col = vec3(
    bg(c + lp + off * (1.0 - uDisp)).r,
    bg(c + lp + off).g,
    bg(c + lp + off * (1.0 + uDisp)).b
  );

  // Tame bright spots inside glass so text stays legible
  col -= max(col - 0.58, 0.0) * 0.7;

  // Thin directional specular highlight on rim facing pointer + fainter opposite edge
  vec2 ld = (uLight - c) / (length(uLight - c) + 1e-5);
  float line = 1.0 - smoothstep(0.0, 1.8, di);
  float hl = line * (pow(max(dot(n, ld), 0.0), 5.0) + 0.3 * pow(max(dot(n, -ld), 0.0), 5.0)) * uHi;

  // Subtle crisp edge contour only when nested inside another glass bar so it separates cleanly without haze
  if (isInner && hasParent) {
    hl += line * 0.14;
  }

  return clamp(col + hl, 0.0, 1.0);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / uDpr, uRes.y - gl_FragCoord.y / uDpr);

  float outerShadow = 0.0;
  float anyGlass = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uN) break;
    vec4 R = uRect[i];
    float rad = clamp(uRad[i], 0.0, min(R.z, R.w));
    float d = sdr(p, R.xy, R.zw, rad);
    float mask = smoothstep(0.5, -0.5, d);
    anyGlass = max(anyGlass, mask);

    // Shadow only for primary shapes (avoid double dark halo from nested active pill outside nav)
    if (i == 0 || sdr(R.xy, uRect[0].xy, uRect[0].zw, clamp(uRad[0], 0.0, min(uRect[0].z, uRect[0].w))) >= 0.0) {
      float sd = sdr(p - vec2(0.0, 10.0), R.xy, R.zw, rad);
      outerShadow = max(outerShadow, 1.0 - smoothstep(-6.0, 26.0, sd));
    }
  }

  vec3 base = (uClip > 0.5) ? vec3(0.0) : bg(p) * (1.0 - 0.55 * outerShadow);

  if (anyGlass < 0.001) {
    if (uClip > 0.5) {
      o = vec4(0.0, 0.0, 0.0, outerShadow * 0.42);
      return;
    }
    o = vec4(base, 1.0);
    return;
  }

  vec3 accum = base;
  float totalAlpha = 0.0;

  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uN) break;
    vec4 R = uRect[i];
    float rad = clamp(uRad[i], 0.0, min(R.z, R.w));
    float d = sdr(p, R.xy, R.zw, rad);
    float mask = smoothstep(0.5, -0.5, d);
    bool isInner = (i > 0) && (uN > 1);
    bool insideFirst = isInner && (sdr(R.xy, uRect[0].xy, uRect[0].zw, clamp(uRad[0], 0.0, min(uRect[0].z, uRect[0].w))) < 0.0);

    // Subtle elevation shadow onto parent glass bar beneath nested active pill
    if (insideFirst) {
      float innerSd = sdr(p - vec2(0.0, 3.0), R.xy, R.zw, rad);
      float innerSh = (1.0 - smoothstep(-2.0, 10.0, innerSd)) * (1.0 - mask);
      accum *= (1.0 - 0.16 * innerSh);
    }

    if (mask > 0.001) {
      vec3 glassCol = shadeGlass(p, R, rad, d, isInner, insideFirst);
      accum = mix(accum, glassCol, mask);
      totalAlpha = max(totalAlpha, mask);
    }
  }

  if (uClip > 0.5) {
    float outAlpha = max(totalAlpha, outerShadow * 0.42 * (1.0 - totalAlpha));
    o = vec4(accum * totalAlpha, outAlpha);
    return;
  }

  o = vec4(accum, 1.0);
}`;

  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.warn('liquidGlass shader compile error:', gl.getShaderInfoLog(s));
    }
    return s;
  };

  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('liquidGlass program link error:', gl.getProgramInfoLog(prog));
    st.textContent = FALLBACK_CSS;
    canvas.remove();
    return noop;
  }

  gl.useProgram(prog);
  const U = {};
  [
    'uRes',
    'uLight',
    'uAreaOrigin',
    'uViewport',
    'uDpr',
    'uTime',
    'uRim',
    'uBend',
    'uDisp',
    'uZoom',
    'uHi',
    'uHasImg',
    'uImgA',
    'uImgOff',
    'uImgPosY',
    'uClip',
    'uN',
    'uRect',
    'uRad',
    'uTex',
  ].forEach((k) => {
    U[k] = gl.getUniformLocation(prog, k);
  });
  gl.uniform1i(U.uTex, 0);

  let tex = null;
  let liveCanvas = null;
  let texDirty = false;
  let imgA = 1;
  let dirty = true;
  let dead = false;
  let vis = true;
  let raf = 0;
  let lastSig = '';
  let w = 1;
  let h = 1;
  const L = { x: 0, y: 0 };
  const Lt = { x: 0, y: -200 };
  const rects = new Float32Array(MAX * 4);
  const rads = new Float32Array(MAX);

  function uploadTextureSource(source, natW, natH) {
    if (dead) return;
    if (!tex) {
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ].forEach(([a, b]) => gl.texParameteri(gl.TEXTURE_2D, a, b));
    } else {
      gl.bindTexture(gl.TEXTURE_2D, tex);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    imgA = natW / Math.max(1, natH);
    dirty = true;
  }

  function loadImage(src) {
    liveCanvas = null;
    if (tex) {
      gl.deleteTexture(tex);
      tex = null;
    }
    dirty = true;

    if (!src) {
      update();
      return;
    }

    if (typeof HTMLCanvasElement !== 'undefined' && src instanceof HTMLCanvasElement) {
      liveCanvas = src;
      if (src.width > 0 && src.height > 0) {
        uploadTextureSource(src, src.width, src.height);
      }
      update();
      return;
    }

    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      if (dead) return;
      const natW = im.naturalWidth || im.width || 1600;
      const natH = im.naturalHeight || im.height || 1000;
      const maxSide = 1600;
      const scale = Math.min(1, maxSide / Math.max(natW, natH));
      const tw = Math.max(1, Math.round(natW * scale));
      const th = Math.max(1, Math.round(natH * scale));
      const offscreen = document.createElement('canvas');
      offscreen.width = tw;
      offscreen.height = th;
      const ctx = offscreen.getContext('2d');
      let source = im;
      if (ctx) {
        ctx.drawImage(im, 0, 0, tw, th);
        source = offscreen;
      }
      uploadTextureSource(source, natW, natH);
      update();
    };
    im.onerror = () => console.warn('liquidGlass: failed to load image (check CORS/URL):', src);
    im.src = src;
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const nextW = Math.max(area.clientWidth, 1);
    const nextH = Math.max(area.clientHeight, 1);
    const nextCW = Math.round(nextW * dpr);
    const nextCH = Math.round(nextH * dpr);
    w = nextW;
    h = nextH;
    if (canvas.width !== nextCW || canvas.height !== nextCH) {
      canvas.width = nextCW;
      canvas.height = nextCH;
      dirty = true;
    }
  }

  function frame(now) {
    raf = 0;
    if (dead || !vis || document.hidden) return;
    if (typeof o.onBeforeFrame === 'function') {
      const updated = o.onBeforeFrame(now);
      if (updated) {
        texDirty = true;
        dirty = true;
      }
    }

    const ar = area.getBoundingClientRect();
    let n = 0;
    for (const el of area.querySelectorAll('[data-glass]')) {
      if (n >= MAX) break;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const raw = window.getComputedStyle(el).borderTopLeftRadius.split(' ')[0];
      let rad = parseFloat(raw) || 0;
      if (raw.indexOf('%') > -1) rad = (rad / 100) * r.width;
      rad = Math.min(rad, r.width / 2, r.height / 2);
      rects.set(
        [r.left - ar.left + r.width / 2, r.top - ar.top + r.height / 2, r.width / 2, r.height / 2],
        n * 4
      );
      rads[n++] = rad;
    }

    L.x += (Lt.x - L.x) * 0.14;
    L.y += (Lt.y - L.y) * 0.14;
    const anim = !reduce.matches && !o.image;
    const settled = Math.abs(Lt.x - L.x) < 0.15 && Math.abs(Lt.y - L.y) < 0.15;
    const vpW = o.viewportAligned ? window.innerWidth : 0;
    const vpH = o.viewportAligned ? window.innerHeight : 0;

    const sig = [
      w,
      h,
      n,
      o.rimWidth,
      o.bend,
      o.dispersion,
      o.zoom,
      o.highlight,
      o.imageOffsetY,
      ar.left.toFixed(1),
      ar.top.toFixed(1),
      vpW,
      vpH,
      Array.from(rects.subarray(0, n * 4)).map((v) => v.toFixed(1)),
      L.x.toFixed(1),
      L.y.toFixed(1),
    ].join();

    if (anim || dirty || texDirty || !settled || sig !== lastSig) {
      if (texDirty && liveCanvas && liveCanvas.width > 0 && liveCanvas.height > 0) {
        uploadTextureSource(liveCanvas, liveCanvas.width, liveCanvas.height);
        texDirty = false;
      }
      lastSig = sig;
      dirty = false;
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (o.clipToGlass) {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.uniform2f(U.uRes, w, h);
      gl.uniform2f(U.uLight, L.x, L.y);
      gl.uniform2f(U.uAreaOrigin, ar.left, ar.top);
      gl.uniform2f(U.uViewport, vpW, vpH);
      gl.uniform1f(U.uDpr, canvas.width / w);
      gl.uniform1f(U.uTime, reduce.matches ? 0 : now / 1000);
      gl.uniform1f(U.uRim, o.rimWidth);
      gl.uniform1f(U.uBend, o.bend);
      gl.uniform1f(U.uDisp, o.dispersion);
      gl.uniform1f(U.uZoom, o.zoom);
      gl.uniform1f(U.uHi, o.highlight);
      gl.uniform1f(U.uHasImg, tex ? 1 : 0);
      gl.uniform1f(U.uImgA, imgA);
      gl.uniform1f(U.uImgOff, o.imageOffsetY || 0);
      gl.uniform1f(U.uImgPosY, o.imagePositionY ?? 0.5);
      gl.uniform1f(U.uClip, o.clipToGlass ? 1 : 0);
      gl.uniform1i(U.uN, n);
      gl.uniform4fv(U.uRect, rects);
      gl.uniform1fv(U.uRad, rads);
      if (tex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    if (!raf && (anim || !settled || dirty || texDirty)) {
      raf = window.requestAnimationFrame(frame);
    }
  }

  function update() {
    if (!raf && vis && !document.hidden && !dead) {
      raf = window.requestAnimationFrame(frame);
    }
  }

  const onMove = (e) => {
    const r = area.getBoundingClientRect();
    Lt.x = e.clientX - r.left;
    Lt.y = e.clientY - r.top;
    dirty = true;
    update();
  };

  const onViewportChange = () => {
    dirty = true;
    update();
  };

  const ro = new ResizeObserver(resize);
  const io = new IntersectionObserver((es) => {
    vis = es[0].isIntersecting;
    update();
  });
  ro.observe(area);
  io.observe(area);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('scroll', onViewportChange, { passive: true });
  window.addEventListener('resize', onViewportChange, { passive: true });
  document.addEventListener('visibilitychange', update);
  reduce.addEventListener('change', onViewportChange);

  resize();
  L.x = Lt.x = w * 0.3;
  loadImage(o.image);
  update();

  return {
    set(opt) {
      if (dead) return;
      const prev = o.image;
      Object.assign(o, opt || {});
      if (opt && 'image' in opt && o.image !== prev) {
        loadImage(o.image);
      }
      dirty = true;
      update();
    },
    refresh(uploadSource = false) {
      if (dead) return;
      resize();
      if (uploadSource) texDirty = true;
      dirty = true;
      update();
    },
    destroy() {
      if (dead) return;
      dead = true;
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onViewportChange);
      window.removeEventListener('resize', onViewportChange);
      document.removeEventListener('visibilitychange', update);
      reduce.removeEventListener('change', onViewportChange);
      if (tex) gl.deleteTexture(tex);
      canvas.remove();
      st.remove();
      area.style.position = prevPos;
      area.style.isolation = prevIso;
      const x = gl.getExtension('WEBGL_lose_context');
      if (x) x.loseContext();
    },
  };
}

export default createLiquidGlass;
