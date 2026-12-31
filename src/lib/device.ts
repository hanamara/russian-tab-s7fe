import { useEffect, useState } from 'react';

/**
 * Detects compact smartphones (Galaxy S21 360x800, POCO C51 360x800) vs tablets/desktops
 * (Galaxy Tab S7 FE, PC/Mac with XPPen Deco mini7) AND dynamically detects external styluses
 * (such as XPPen Deco mini7 connected to POCO C51 via OTG, or S Pen on Tab S7 FE).
 */
export interface DeviceInputProfile {
  /** True on narrow phone screens (< 768px CSS width, e.g. Galaxy S21, POCO C51) */
  isCompactPhone: boolean;
  /** True once any hardware stylus (S Pen / XPPen Deco mini7 / Wacom) hovers or touches */
  penDetected: boolean;
  /** True when writing/drawing pads should be shown by default (tablet/desktop OR OTG pen attached) */
  hasPenExperience: boolean;
}

let cachedPenDetected = false;

export function useDeviceInputProfile(): DeviceInputProfile {
  const [isCompactPhone, setIsCompactPhone] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [penDetected, setPenDetected] = useState<boolean>(() => cachedPenDetected);

  useEffect(() => {
    const onResize = () => {
      setIsCompactPhone(window.innerWidth < 768);
    };

    const onAnyPointer = (e: PointerEvent) => {
      if (e.pointerType === 'pen' && !cachedPenDetected) {
        cachedPenDetected = true;
        setPenDetected(true);
      }
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('pointerdown', onAnyPointer, { passive: true });
    window.addEventListener('pointermove', onAnyPointer, { passive: true });

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointerdown', onAnyPointer);
      window.removeEventListener('pointermove', onAnyPointer);
    };
  }, []);

  return {
    isCompactPhone,
    penDetected,
    hasPenExperience: !isCompactPhone || penDetected,
  };
}
