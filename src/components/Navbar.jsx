import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { useLiquidGlass } from '../hooks/useLiquidGlass';

const navItems = [
  { name: "Home", url: "#Home" },
  { name: "About", url: "#About" },
  { name: "Portfolio", url: "#Portofolio" },
  { name: "Contact", url: "#Contact" },
];

export default function Navbar({ activeSection = "Home" }) {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState(activeSection || "Home");
  const [heroBg, setHeroBg] = useState({ image: '/img10.svg', offsetY: 0 });
  const isClickingRef = useRef(false);
  const glassAreaRef = useRef(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const glassRef = useLiquidGlass(
    glassAreaRef,
    {
      rimWidth: 38,
      bend: 1.4,
      dispersion: 0.22,
      zoom: 1.06,
      highlight: 0.9,
      image: heroBg.image,
      imageOffsetY: heroBg.offsetY,
      imagePositionY: 0.2,
      viewportAligned: true,
      clipToGlass: true,
    },
    mounted
  );

  // Sync SDF shape bounds whenever active pill transitions across links
  useEffect(() => {
    glassRef.current?.refresh();
  }, [activeTab, mounted, glassRef]);

  // Update activeTab when activeSection prop changes (from external scroll watcher)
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

  // Track Hero parallax image position and active section on scroll
  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      ticking = false;

      // Match Hero Layer 1 (/img10.svg) parallax offset while #Home is behind navbar
      const hero = document.getElementById("Home");
      if (hero) {
        const heroRect = hero.getBoundingClientRect();
        const inHero = heroRect.bottom > 110;
        if (inHero) {
          const progress = Math.min(1, Math.max(0, -heroRect.top / Math.max(1, heroRect.height)));
          const offsetY = Math.round(-0.12 * window.innerHeight * progress);
          setHeroBg((prev) =>
            prev.image === '/img10.svg' && prev.offsetY === offsetY
              ? prev
              : { image: '/img10.svg', offsetY }
          );
        } else {
          setHeroBg((prev) => (prev.image === null ? prev : { image: null, offsetY: 0 }));
        }
      }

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
    window.addEventListener("resize", onScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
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
    <div className="fixed top-3 md:top-5 left-0 right-0 z-[9999] pointer-events-none flex justify-center">
      <motion.div
        ref={glassAreaRef}
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        onUpdate={() => glassRef.current?.refresh()}
        onAnimationComplete={() => glassRef.current?.refresh()}
        className="relative isolate pointer-events-none px-9 py-8 -my-8"
      >
        <nav
          data-glass
          aria-label="Primary Navigation"
          className="pointer-events-auto flex items-center gap-1 sm:gap-2 py-2 px-2.5 rounded-full relative z-0 border-0 shadow-none"
          style={{ backgroundColor: "transparent" }}
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.name;

            return (
              <a
                key={item.name}
                href={item.url}
                onClick={(e) => handleClick(e, item.url, item.name)}
                className={`relative cursor-pointer text-xs md:text-sm font-semibold tracking-[-0.01em] px-4 py-2 md:px-6 md:py-2 rounded-full border-0 shadow-none transition-colors duration-200 select-none ${
                  isActive
                    ? "text-white"
                    : "text-white/70 hover:text-white"
                }`}
              >
                {/* Second data-glass shape: refracting liquid glass active pill */}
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
