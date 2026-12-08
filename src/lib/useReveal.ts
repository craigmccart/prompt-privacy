import { useEffect, useRef, useState } from 'react';

/**
 * Fires once when the element scrolls into view, for the redaction-reveal and
 * bar-fill signature animations. Short-circuits to revealed immediately when the
 * user prefers reduced motion or IntersectionObserver is unavailable, so a value
 * is never left hidden.
 */
export function useReveal<T extends HTMLElement = HTMLElement>(
  threshold = 0.35
): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }

    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);

  return [ref, revealed];
}
