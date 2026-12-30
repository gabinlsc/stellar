'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Cross } from './Toasts';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Fenêtre modale : titre, fermeture par la croix, Échap (géré par PanelHost) ou un clic à côté ; le focus reste
 * dans la fenêtre et revient à l'élément d'origine à la fermeture.
 */
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>(
      'input:not([disabled]), select, textarea',
    );
    (first ?? box.current)?.focus();
    return () => previous?.focus();
  }, []);

  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !box.current) return;
    const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!items.length) return;
    const [a, z] = [items[0]!, items[items.length - 1]!];
    if (e.shiftKey && document.activeElement === a) {
      e.preventDefault();
      z.focus();
    } else if (!e.shiftKey && document.activeElement === z) {
      e.preventDefault();
      a.focus();
    }
  };

  return (
    <div
      className="backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        onKeyDown={trap}
        className="sheet dialog"
      >
        <div className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button onClick={onClose} aria-label="Fermer">
            <Cross />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
