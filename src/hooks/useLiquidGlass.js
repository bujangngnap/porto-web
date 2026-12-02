import { useEffect, useRef } from 'react';
import { createLiquidGlass } from '../lib/liquidGlass';

/**
 * React hook wrapping WebGL2 real-refracting liquid glass on `ref` with unmount cleanup.
 */
export function useLiquidGlass(ref, options, enabled = true) {
  const glassRef = useRef(null);

  useEffect(() => {
    if (!enabled || !ref.current) return undefined;
    glassRef.current = createLiquidGlass(ref.current, options);
    return () => {
      glassRef.current?.destroy();
      glassRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    glassRef.current?.set(options);
  }, [
    enabled,
    options?.image,
    options?.imageOffsetY,
    options?.imagePositionY,
    options?.viewportAligned,
    options?.clipToGlass,
    options?.rimWidth,
    options?.bend,
    options?.dispersion,
    options?.zoom,
    options?.highlight,
  ]);

  return glassRef;
}

export default useLiquidGlass;
