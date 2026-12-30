'use client';

import { dismissToast, useToasts } from '@/lib/toast';

export function Toasts() {
  const toasts = useToasts();
  return (
    <div aria-live="polite" className="toasts">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.kind === 'error' ? 'alert' : 'status'}
          className="toast"
          data-kind={t.kind}
        >
          <p>{t.text}</p>
          <button aria-label="Fermer le message" onClick={() => dismissToast(t.id)}>
            <Cross />
          </button>
        </div>
      ))}
    </div>
  );
}

export const Cross = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden focusable="false">
    <path stroke="currentColor" strokeWidth="2.800" d="m5 5 14 14M19 5 5 19" />
  </svg>
);
