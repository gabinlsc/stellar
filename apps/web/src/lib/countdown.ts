'use client';

import { useEffect, useState } from 'react';

/**
 * Compte à rebours affiché à partir du temps restant donné par le serveur (le serveur seul tranche). Il repart à
 * chaque nouvelle clé.
 */
export function useCountdown(ms: number | null, key: string): number {
  const [left, setLeft] = useState(ms ?? 0);
  useEffect(() => {
    if (ms === null) return;
    const start = performance.now();
    setLeft(ms);
    const t = setInterval(() => setLeft(Math.max(0, ms - (performance.now() - start))), 100);
    return () => clearInterval(t);
  }, [ms, key]);
  return left;
}
