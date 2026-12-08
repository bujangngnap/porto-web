import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { createLiquidGlass } from '../lib/liquidGlass';

const navItems = [
  { name: "Home", url: "#Home" },
  { name: "About", url: "#About" },
  { name: "Portfolio", url: "#Portofolio" },
  { name: "Contact", url: "#Contact" },
];

function parseAlpha(colorStr) {
  if (!colorStr || colorStr === 'transparent') return 0;
  const match = colorStr.match(/rgba?\(([^)]+)\)/i);
  if (!match) return 1;
  const parts = match[1].split(',').map((s) => s.trim());
  if (parts.length < 4) return 1;
  const a = parseFloat(parts[3]);
  return Number.isNaN(a) ? 1 : a;
}

function parseObjectPos(val) {
  const tokens = (val || '50% 50%').trim().split(/\s+/);
  const mapToken = (tok, fallback) => {
    if (!tok) return fallback;
    if (tok === 'left' || tok === 'top') return 0;
    if (tok === 'center') return 0.5;
    if (tok === 'right' || tok === 'bottom') return 1;
    if (tok.endsWith('%')) return Math.min(1, Math.max(0, parseFloat(tok) / 100));
    return fallback;
  };
  return [mapToken(tokens[0], 0.5), mapToken(tokens[1] || tokens[0], 0.5)];
}

function isSameOriginSafe(img) {
  const src = img.currentSrc || img.src || '';
  if (!src) return false;
  if (src.startsWith('data:') || src.startsWith('blob:')) return true;
  if (img.crossOrigin === 'anonymous') return true;
  try {
    const u = new URL(src, window.location.href);
    return u.origin === window.location.origin;
  } catch {
    return false;
  }
}

function getCachedDrawable(img, cache) {
  const src = img.currentSrc || img.src || '';
  if (!src.toLowerCase().includes('.svg')) return img;
  if (cache.has(src)) return cache.get(src);

  const natW = img.naturalWidth || img.width || 1200;
  const natH = img.naturalHeight || img.height || 800;
  const maxSide = 1200;
  const scale = Math.min(1, maxSide / Math.max(natW, natH));
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(natW * scale));
  off.height = Math.max(1, Math.round(natH * scale));
  const octx = off.getContext('2d');
  if (octx) {
    try {
      octx.drawImage(img, 0, 0, off.width, off.height);
      cache.set(src, off);
      return off;
    } catch {
      return img;
    }
  }
  return img;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function captureNavbarBackdrop(canvas, areaEl, navRootEl, svgCache, range) {
  if (!canvas || !areaEl) return false;
  const ar = areaEl.getBoundingClientRect();
  if (ar.width < 2 || ar.height < 2) return false;

  const dpr = 1.5;
  const cw = Math.max(2, Math.round(ar.width * dpr));
  const ch = Math.max(2, Math.round(ar.height * dpr));
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#030712';
  ctx.fillRect(0, 0, ar.width, ar.height);

  const root = document.querySelector('main') || document.body;
  const margin = 8;
  const ops = [];
  let seq = 0;

  const overlaps = (r) =>
    r.width > 0.5 &&
    r.height > 0.5 &&
    r.right >= ar.left - margin &&
    r.left <= ar.right + margin &&
    r.bottom >= ar.top - margin &&
    r.top <= ar.bottom + margin;

  const walk = (el, zOrder, alphaAccum) => {
    if (!el || el === navRootEl || navRootEl?.contains(el)) return;
    if (el.nodeType !== 1) return;

    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const selfAlpha = parseFloat(cs.opacity);
    const totalAlpha = alphaAccum * (Number.isNaN(selfAlpha) ? 1 : selfAlpha);
    if (totalAlpha <= 0.02) return;

    const r = el.getBoundingClientRect();
    const isScrollOverflowClip =
      cs.overflow === 'hidden' || cs.overflow === 'clip' || cs.overflowX === 'hidden' || cs.overflowY === 'hidden';
    const visibleInArea = overlaps(r);
    if (!visibleInArea && isScrollOverflowClip) return;

    const parsedZ = cs.zIndex !== 'auto' ? parseFloat(cs.zIndex) : NaN;
    const nextZ = !Number.isNaN(parsedZ) ? parsedZ : zOrder;

    if (visibleInArea) {
      if (el.tagName === 'IMG' && el.complete && el.naturalWidth > 0 && isSameOriginSafe(el)) {
        const drawable = getCachedDrawable(el, svgCache);
        const [px, py] = parseObjectPos(cs.objectPosition);
        const fit = cs.objectFit || 'fill';
        const opZ = nextZ;
        const order = seq++;
        ops.push({
          z: opZ,
          order,
          draw() {
            const dw0 = drawable.width || el.naturalWidth;
            const dh0 = drawable.height || el.naturalHeight;
            let dx = r.left - ar.left;
            let dy = r.top - ar.top;
            let dw = r.width;
            let dh = r.height;
            if (fit === 'cover' || fit === 'contain') {
              const s = fit === 'cover' ? Math.max(r.width / dw0, r.height / dh0) : Math.min(r.width / dw0, r.height / dh0);
              dw = dw0 * s;
              dh = dh0 * s;
              dx = r.left - ar.left + (r.width - dw) * px;
              dy = r.top - ar.top + (r.height - dh) * py;
            }
            ctx.save();
            ctx.globalAlpha = totalAlpha;
            ctx.beginPath();
            ctx.rect(r.left - ar.left, r.top - ar.top, r.width, r.height);
            ctx.clip();
            try {
              ctx.drawImage(drawable, dx, dy, dw, dh);
            } catch {
              // ignore unready drawable
            }
            ctx.restore();
          },
        });
      } else if (el.tagName === 'CANVAS' && el.width > 0 && el.height > 0) {
        const opZ = nextZ;
        const order = seq++;
        ops.push({
          z: opZ,
          order,
          draw() {
            ctx.save();
            ctx.globalAlpha = totalAlpha;
            try {
              ctx.drawImage(el, r.left - ar.left, r.top - ar.top, r.width, r.height);
            } catch {
              // ignore tainted canvas
            }
            ctx.restore();
          },
        });
      } else {
        const bgAlpha = parseAlpha(cs.backgroundColor);
        const borderW = parseFloat(cs.borderTopWidth) || 0;
        const borderAlpha = borderW >= 0.8 ? parseAlpha(cs.borderTopColor) : 0;
        if (bgAlpha > 0.04 || borderAlpha > 0.08) {
          const rad = parseFloat(cs.borderTopLeftRadius) || 0;
          const opZ = nextZ;
          const order = seq++;
          ops.push({
            z: opZ,
            order,
            draw() {
              ctx.save();
              ctx.globalAlpha = totalAlpha;
              drawRoundedRectPath(ctx, r.left - ar.left, r.top - ar.top, r.width, r.height, rad);
              if (bgAlpha > 0.04) {
                ctx.fillStyle = cs.backgroundColor;
                ctx.fill();
              }
              if (borderAlpha > 0.08) {
                ctx.lineWidth = borderW;
                ctx.strokeStyle = cs.borderTopColor;
                ctx.stroke();
              }
              ctx.restore();
            },
          });
        }
      }
    }

    for (let child = el.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) {
        walk(child, nextZ, totalAlpha);
      } else if (child.nodeType === 3 && visibleInArea && child.textContent && child.textContent.trim()) {
        range.selectNodeContents(child);
        const rects = range.getClientRects();
        if (!rects.length) continue;

        const fontSize = parseFloat(cs.fontSize) || 16;
        const upper = cs.textTransform === 'uppercase';
        const rawText = upper ? child.textContent.toUpperCase() : child.textContent;
        const fontStr = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;

        if (rects.length === 1) {
          const tr = rects[0];
          if (overlaps(tr)) {
            const opZ = nextZ + 0.1;
            const order = seq++;
            ops.push({
              z: opZ,
              order,
              draw() {
                ctx.save();
                ctx.globalAlpha = totalAlpha;
                ctx.font = fontStr;
                ctx.fillStyle = cs.color;
                ctx.textBaseline = 'alphabetic';
                ctx.fillText(rawText.trim(), tr.left - ar.left, tr.top - ar.top + fontSize * 0.84);
                ctx.restore();
              },
            });
          }
        } else {
          // Sample intersecting line bounding box for wrapped paragraphs/headings
          const tr = range.getBoundingClientRect();
          if (overlaps(tr)) {
            const words = rawText.trim().split(/\s+/);
            const opZ = nextZ + 0.1;
            const order = seq++;
            ops.push({
              z: opZ,
              order,
              draw() {
                ctx.save();
                ctx.globalAlpha = totalAlpha;
                ctx.font = fontStr;
                ctx.fillStyle = cs.color;
                ctx.textBaseline = 'alphabetic';
                let wx = tr.left - ar.left;
                let wy = tr.top - ar.top + fontSize * 0.84;
                const maxW = Math.max(40, tr.width);
                const lineH = parseFloat(cs.lineHeight) || fontSize * 1.2;
                const spaceW = ctx.measureText(' ').width;
                for (const word of words) {
                  const ww = ctx.measureText(word).width;
                  if (wx - (tr.left - ar.left) + ww > maxW && wx > tr.left - ar.left) {
                    wx = tr.left - ar.left;
                    wy += lineH;
                  }
                  if (wy >= -fontSize && wy <= ar.height + fontSize) {
                    ctx.fillText(word, wx, wy);
                  }
                  wx += ww + spaceW;
                }
                ctx.restore();
              },
            });
          }
        }
      }
    }
  };

  walk(root, 0, 1);

  ops.sort((a, b) => (a.z !== b.z ? a.z - b.z : a.order - b.order));
  for (let i = 0; i < ops.length; i++) {
    ops[i].draw();
  }

  // Detect underlying section theme luminance (avoids flipping on single white Hero letters)
  const hitEls = document.elementsFromPoint(ar.left + ar.width * 0.5, ar.top + ar.height * 0.5);
  for (const hitEl of hitEls) {
    if (!hitEl || hitEl === navRootEl || navRootEl?.contains(hitEl)) continue;
    const hcs = window.getComputedStyle(hitEl);
    const bgA = parseAlpha(hcs.backgroundColor);
    if (bgA > 0.5) {
      const m = hcs.backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
      if (m) {
        return (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
      }
    }
  }
  return 0.1;
}

export default function Navbar({ activeSection = "Home" }) {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState(activeSection || "Home");
  const [isLightBg, setIsLightBg] = useState(false);
  const isClickingRef = useRef(false);
  const navRootRef = useRef(null);
  const glassAreaRef = useRef(null);
  const glassRef = useRef(null);
  const backdropCanvasRef = useRef(null);
  const svgCacheRef = useRef(new Map());

  useEffect(() => {
    setMounted(true);
  }, []);

  // Initialize self-contained WebGL2 Liquid Glass & clean up cleanly on unmount
  useEffect(() => {
    if (!mounted || !glassAreaRef.current) return undefined;

    if (!backdropCanvasRef.current) {
      backdropCanvasRef.current = document.createElement('canvas');
    }
    const backdropCanvas = backdropCanvasRef.current;
    const range = document.createRange();

    captureNavbarBackdrop(
      backdropCanvas,
      glassAreaRef.current,
      navRootRef.current,
      svgCacheRef.current,
      range
    );

    const glass = createLiquidGlass(glassAreaRef.current, {
      rimWidth: 38,
      bend: 1.4,
      dispersion: 0.22,
      zoom: 1.06,
      highlight: 0.9,
      image: backdropCanvas,
      clipToGlass: true,
    });
    glassRef.current = glass;

    let rafId = 0;
    let settleUntil = performance.now() + 900;

    const syncBackdrop = () => {
      if (!glassAreaRef.current || !glassRef.current) return;
      const lum = captureNavbarBackdrop(
        backdropCanvas,
        glassAreaRef.current,
        navRootRef.current,
        svgCacheRef.current,
        range
      );
      setIsLightBg((prev) => (prev ? lum >= 0.62 : lum > 0.74));
      glassRef.current.refresh();
    };

    const tickSettle = () => {
      rafId = 0;
      syncBackdrop();
      if (performance.now() < settleUntil) {
        rafId = window.requestAnimationFrame(tickSettle);
      }
    };

    const scheduleSync = (durationMs = 260) => {
      settleUntil = Math.max(settleUntil, performance.now() + durationMs);
      if (!rafId) {
        rafId = window.requestAnimationFrame(tickSettle);
      }
    };

    const onScrollOrResize = () => scheduleSync(220);

    // Run initial settle frames for Hero kinetic typography entrance & SVG image decode
    rafId = window.requestAnimationFrame(tickSettle);
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    const imgLoadHandler = () => scheduleSync(120);
    window.addEventListener('load', imgLoadHandler);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('load', imgLoadHandler);
      range.detach();
      glass.destroy();
      glassRef.current = null;
    };
  }, [mounted]);

  // Sync SDF shape bounds whenever active pill transitions across links
  useEffect(() => {
    glassRef.current?.refresh();
  }, [activeTab, mounted]);

  // Update activeTab when activeSection prop changes
  useEffect(() => {
    if (!isClickingRef.current) {
      const match = navItems.find(
        (item) =>
          item.name.toLowerCase() === activeSection.toLowerCase() ||
          (item.name === "Portfolio" && activeSection.toLowerCase() === "portofolio")
      );
      if (match) {
        setActiveTab(match.name);
      }
    }
  }, [activeSection]);

  // Track active section on scroll
  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      ticking = false;
      if (isClickingRef.current) return;

      const triggerY = window.innerHeight * 0.38;
      let current = navItems[0].name;

      for (const item of navItems) {
        const el = document.querySelector(item.url);
        if (el && el.getBoundingClientRect().top <= triggerY) {
          current = item.name;
        }
      }

      setActiveTab((prev) => (prev !== current ? current : prev));
    };

    const onScroll = () => {
      if (!ticking) {
        requestAnimationFrame(handleScroll);
        ticking = true;
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const handleClick = (e, url, name) => {
    e.preventDefault();
    const target = document.querySelector(url);
    if (target) {
      isClickingRef.current = true;
      setActiveTab(name);

      const offset = url === "#Portofolio" || url === "#Home" ? 0 : 60;
      const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - offset);

      if (window.lenis) {
        window.lenis.scrollTo(top, { duration: 0.9 });
      } else {
        window.scrollTo({ top, behavior: "smooth" });
      }

      setTimeout(() => {
        isClickingRef.current = false;
      }, 1000);
    }
  };

  if (!mounted) return null;

  return (
    <div
      ref={navRootRef}
      className="fixed top-3 md:top-5 left-0 right-0 z-[9999] pointer-events-none flex justify-center"
    >
      <motion.div
        ref={glassAreaRef}
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        onUpdate={() => glassRef.current?.refresh()}
        onAnimationComplete={() => glassRef.current?.refresh()}
        className="relative isolate pointer-events-none px-14 py-14 -my-14"
      >
        <nav
          data-glass
          aria-label="Primary Navigation"
          className="pointer-events-auto flex items-center gap-1 sm:gap-2 py-2 px-2.5 rounded-full relative z-0 border-0 shadow-none"
          style={{ backgroundColor: "transparent" }}
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.name;
            const linkColorClass = isLightBg
              ? isActive
                ? "text-zinc-950"
                : "text-zinc-700 hover:text-zinc-950"
              : isActive
                ? "text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]"
                : "text-white/75 hover:text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]";

            return (
              <a
                key={item.name}
                href={item.url}
                onClick={(e) => handleClick(e, item.url, item.name)}
                className={`relative cursor-pointer text-xs md:text-sm font-semibold tracking-[-0.01em] px-4 py-2 md:px-6 md:py-2 rounded-full border-0 shadow-none transition-colors duration-200 select-none ${linkColorClass}`}
              >
                {isActive && (
                  <motion.div
                    layoutId="active-nav-pill"
                    data-glass
                    onUpdate={() => glassRef.current?.refresh()}
                    className="absolute inset-0 rounded-full z-0 border-0 shadow-none pointer-events-none"
                    style={{ backgroundColor: "transparent" }}
                    transition={{ type: "spring", stiffness: 320, damping: 32 }}
                  />
                )}

                <span className="relative z-10">{item.name}</span>
              </a>
            );
          })}
        </nav>
      </motion.div>
    </div>
  );
}
