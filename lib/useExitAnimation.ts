'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export function useExitAnimation(onExit: () => void, duration = 160) {
  const [isExiting, setIsExiting] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = useCallback(() => {
    if (timeoutRef.current !== null) return;
    setIsExiting(true);
    const exitDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0
      : duration;
    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      setIsExiting(false);
      onExit();
    }, exitDuration);
  }, [duration, onExit]);

  const cancel = useCallback(() => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setIsExiting(false);
  }, []);

  useEffect(
    () => () => {
      if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
    },
    []
  );

  return { isExiting, close, cancel };
}
