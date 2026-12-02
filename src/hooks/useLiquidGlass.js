import { useEffect, useRef } from 'react';
import { createLiquidGlass } from '../lib/liquidGlass';

/**
 * React hook wrapper for createLiquidGlass with automatic unmount cleanup.
 */
export function useLiquidGlass(ref, options = {}, enabled = true) {
  const glassRef = useRef(null);
  const {
    rimWidth,
    bend,
    dispersion,
    zoom,
    highlight,
    image,
    imageOffsetY,
    imagePositionY,
    viewportAligned,
    clipToGlass,
  } = options;

  useEffect(() => {
    if (!enabled || !ref.current) return undefined;

    const glass = createLiquidGlass(ref.current, {
      rimWidth,
      bend,
      dispersion,
      zoom,
      highlight,
      image,
      imageOffsetY,
      imagePositionY,
      viewportAligned,
      clipToGlass,
    });
    glassRef.current = glass;

    return () => {
      glass.destroy();
      glassRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, enabled]);

  useEffect(() => {
    if (!enabled || !glassRef.current) return;
    glassRef.current.set({
      rimWidth,
      bend,
      dispersion,
      zoom,
      highlight,
      image,
      imageOffsetY,
      imagePositionY,
      viewportAligned,
      clipToGlass,
    });
  }, [
    enabled,
    rimWidth,
    bend,
    dispersion,
    zoom,
    highlight,
    image,
    imageOffsetY,
    imagePositionY,
    viewportAligned,
    clipToGlass,
  ]);

  return glassRef;
}

export default useLiquidGlass;
