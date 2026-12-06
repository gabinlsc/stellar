import { THEMES } from '@stellar/shared';

/** Nom du thème (liste commune avec la banque) ; à défaut, l'identifiant rendu lisible. */
export const themeLabel = (id: string): string => {
  const known = THEMES[id];
  if (known) return known;
  const s = id.replace(/-/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
