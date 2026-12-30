import type { ReactNode } from 'react';
import { Deck } from './Windshield';

/** Mise en page des pages d'information : une feuille posée sur le tableau de bord. */
export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <main>
      <Deck title={title} zone="lune">
        <article className="sheet prose">
          <p className="muted">Dernière mise à jour : {updated}</p>
          {children}
        </article>
      </Deck>
    </main>
  );
}
