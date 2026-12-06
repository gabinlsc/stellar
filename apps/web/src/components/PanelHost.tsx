'use client';

import { useEffect } from 'react';
import { closePanel, usePanel, type PanelName } from '@/lib/panels';
import { AccountPanel } from './AccountPanel';
import { Modal } from './Modal';

const PANELS: Record<PanelName, { title: string; tone?: string; body: () => React.ReactNode }> = {
  account: { title: 'Mon carnet de bord', body: () => <AccountPanel /> },
};

/** Affiche la fenêtre ouverte (une seule à la fois) ; Échap la ferme. */
export function PanelHost() {
  const open = usePanel();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePanel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  if (!open) return null;
  const p = PANELS[open];
  return (
    <Modal key={open} title={p.title} tone={p.tone} onClose={closePanel}>
      {p.body()}
    </Modal>
  );
}
