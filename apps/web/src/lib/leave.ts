'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';

/** Pendant une manche, « Salle de jeux » devient « Quitter » : l'écran en cours dit ici comment en sortir. */
let leave: (() => void) | null = null;
const listeners = new Set<() => void>();
const set = (fn: (() => void) | null) => {
  leave = fn;
  listeners.forEach((l) => l());
};

export function useLeaveButton(fn: () => void): void {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    set(() => latest.current());
    return () => set(null);
  }, []);
}

export function useLeave(): (() => void) | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => leave,
    () => null,
  );
}
