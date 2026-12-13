'use client';

import { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  prefix?: string;
  className?: string;
}

export function AnimatedNumber({
  value,
  prefix = 'Rp ',
  className = '',
}: AnimatedNumberProps) {
  const [currentValue, setCurrentValue] = useState(value);
  const currentValueRef = useRef(value);

  useEffect(() => {
    let frameId = 0;
    const startValue = currentValueRef.current;
    if (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      startValue === value
    ) {
      currentValueRef.current = value;
      setCurrentValue(value);
      return;
    }

    const startTime = performance.now();
    const animate = (now: number) => {
      const progress = Math.min((now - startTime) / 450, 1);
      const easedProgress = 1 - (1 - progress) ** 3;
      const nextValue = startValue + (value - startValue) * easedProgress;
      currentValueRef.current = nextValue;
      setCurrentValue(nextValue);

      if (progress < 1) {
        frameId = window.requestAnimationFrame(animate);
      } else {
        currentValueRef.current = value;
      }
    };

    frameId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frameId);
  }, [value]);

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {Math.round(currentValue).toLocaleString('id-ID')}
    </span>
  );
}
