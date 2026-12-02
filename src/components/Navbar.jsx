import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { createLiquidGlass } from '../lib/liquidGlass';

const navItems = [
  { name: "Home", url: "#Home" },
  { name: "About", url: "#About" },
  { name: "Portfolio", url: "#Portofolio" },
  { name: "Contact", url: "#Contact" },
];

export default function Navbar({ activeSection = "Home" }) {
  const [mounted, setMounted] = useState(false);
  const [hoveredTab, setHoveredTab] = useState(null);
  const [activeTab, setActiveTab] = useState(activeSection || "Home");
  const [isLightMode, setIsLightMode] = useState(false);
  const isClickingRef = useRef(false);
  const glassAreaRef = useRef(null);
  const glassInstanceRef = useRef(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Initialize WebGL2 Liquid Glass shader behind the navbar capsule
  useEffect(() => {
    if (!mounted || !glassAreaRef.current) return;

    const instance = createLiquidGlass(glassAreaRef.current, {
      rimWidth: 38,
      bend: 1.4,
      dispersion: 0.22,
      zoom: 1.06,
      highlight: 0.9,
      clipToGlass: true,
      glassOpacity: 0.9,
      theme: isLightMode ? 'light' : 'dark',
    });

    glassInstanceRef.current = instance;

    return () => {
      instance.destroy();
      glassInstanceRef.current = null;
    };
  }, [mounted]);

  // Sync light/dark glass refraction palette when scrolling across dark Hero and light Gallery/Contact sections
  useEffect(() => {
    glassInstanceRef.current?.set({
      theme: isLightMode ? 'light' : 'dark',
      glassOpacity: isLightMode ? 0.92 : 0.88,
    });
  }, [isLightMode]);

  // Refresh SDF shape bounds when active tab pill or hover state settles
  useEffect(() => {
    glassInstanceRef.current?.refresh();
  }, [activeTab, mounted]);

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

  // Track scroll position to adapt light/dark mode and active section
  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      ticking = false;

      // Check if inside light section (Portofolio Gallery, PhotoGallery, Contact, or Footer)
      const gallery = document.getElementById("Portofolio-Gallery");
      const portal = document.getElementById("Portofolio");
      const photoGallery = document.getElementById("Gallery");
      const contact = document.getElementById("Contact");
      const footer = document.getElementById("Footer");
      let light = false;
      if (gallery) {
        const rect = gallery.getBoundingClientRect();
        const progress = portal ? parseFloat(portal.dataset.gpProgress || "0") : 0;
        if (progress >= 0.72 || (rect.top <= 120 && rect.bottom >= 120)) {
          light = true;
        }
      }
      if (photoGallery) {
        const pRect = photoGallery.getBoundingClientRect();
        if (pRect.top <= 120 && pRect.bottom >= 120) {
          light = true;
        }
      }
      if (contact) {
        const cRect = contact.getBoundingClientRect();
        if (cRect.top <= 120 && cRect.bottom >= 120) {
          light = true;
        }
      }
      if (footer) {
        const fRect = footer.getBoundingClientRect();
        if (fRect.top <= 120 && fRect.bottom >= 120) {
          light = true;
        }
      }
      setIsLightMode(light);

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
        onUpdate={() => glassInstanceRef.current?.refresh()}
        onAnimationComplete={() => glassInstanceRef.current?.refresh()}
        className="relative isolate pointer-events-none px-7 py-5 -my-5"
      >
        <nav
          data-glass
          aria-label="Primary Navigation"
          className="pointer-events-auto flex items-center gap-1 sm:gap-2 py-1.5 px-2 rounded-full relative z-0"
          style={{ backgroundColor: "transparent" }}
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.name;
            const isHovered = hoveredTab === item.name;

            return (
              <a
                key={item.name}
                href={item.url}
                onClick={(e) => handleClick(e, item.url, item.name)}
                onMouseEnter={() => setHoveredTab(item.name)}
                onMouseLeave={() => setHoveredTab(null)}
                className={`relative cursor-pointer text-xs md:text-sm font-bold px-4 py-2 md:px-6 md:py-2.5 rounded-full transition-colors duration-200 select-none ${
                  isActive
                    ? "text-white"
                    : isLightMode
                    ? "text-zinc-900 hover:text-zinc-950"
                    : "text-white/95 hover:text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                }`}
              >
                {/* Refracted Crystal Active Pill */}
                {isActive && (
                  <motion.div
                    layoutId="active-nav-pill"
                    className={`absolute inset-0 rounded-full z-0 transition-colors duration-300 ${
                      isLightMode
                        ? "bg-zinc-900/90 border border-white/20 shadow-[0_6px_16px_rgba(15,23,42,0.24),inset_0_1px_0_rgba(255,255,255,0.25)]"
                        : "bg-white/[0.18] border border-white/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.5),0_4px_14px_rgba(0,0,0,0.24)]"
                    }`}
                    transition={{ type: "spring", stiffness: 320, damping: 32 }}
                  />
                )}

                {/* Text Label */}
                <span className="relative z-10">{item.name}</span>

                {/* Hover Crystal Sheen */}
                <AnimatePresence>
                  {isHovered && !isActive && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      transition={{ duration: 0.15 }}
                      className={`absolute inset-0 rounded-full z-0 ${
                        isLightMode
                          ? "bg-zinc-900/[0.09] border border-zinc-900/[0.08]"
                          : "bg-white/[0.12] border border-white/20"
                      }`}
                    />
                  )}
                </AnimatePresence>
              </a>
            );
          })}
        </nav>
      </motion.div>
    </div>
  );
}
