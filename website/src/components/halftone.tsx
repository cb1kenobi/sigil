'use client';

import { CELL_PX, halftone, HALFTONE_TONES, type HalftoneVariant } from '@/lib/halftone';
import { useEffect, useRef } from 'react';

/**
 * The halftone, filling its parent, which has to be `relative`; whatever sits
 * above it is `relative` too.
 *
 * One canvas pixel is one cell, scaled up with `image-rendering: pixelated`, so
 * it costs a few tens of thousands of cells to draw and nothing to keep, and it
 * is drawn again only when its size changes. The ground is the variant's darkest
 * tone, which is what shows before the script has run and without one.
 *
 * It does not move, and it is decoration: hidden from assistive technology.
 */
export function Halftone({ variant }: { variant: HalftoneVariant }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) {
      return;
    }
    const tones = HALFTONE_TONES[variant];

    const observer = new ResizeObserver(() => {
      const columns = Math.ceil(element.clientWidth / CELL_PX);
      const rows = Math.ceil(element.clientHeight / CELL_PX);
      if (columns === 0 || rows === 0) {
        return;
      }
      element.width = columns;
      element.height = rows;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
          context.fillStyle = tones[halftone(variant, x, y, columns, rows)]!;
          context.fillRect(x, y, 1, 1);
        }
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [variant]);

  return (
    <canvas
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full [image-rendering:pixelated]"
      ref={canvas}
      style={{ background: HALFTONE_TONES[variant][0] }}
    />
  );
}
