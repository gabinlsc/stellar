import { skinById } from '@stellar/shared';

/**
 * Vaisseau de STELLAR (dessin original, contours épais façon glsc.fr), aux couleurs de l'apparence choisie.
 * Décoratif : masqué aux lecteurs d'écran.
 */
export function Rocket({
  className = '',
  skin = 'classique',
}: {
  className?: string;
  skin?: string;
}) {
  const c = skinById(skin).colors;
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden focusable="false">
      <path
        d="M22 44 12 54l2-12 8-6z"
        fill={c.flame}
        stroke="#111"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M42 20c8-8 14-10 16-10 0 2-2 8-10 16L32 42l-10-10z"
        fill={c.body}
        stroke="#111"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M26 28H16l-6 6 10 2zM36 38v10l-6 6-2-10z"
        fill={c.fins}
        stroke="#111"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <circle cx="42" cy="22" r="5" fill={c.window} stroke="#111" strokeWidth="3" />
      <path
        d="M20 44c-4 2-8 8-8 8s6-4 8-8z"
        fill="#FFD84D"
        stroke="#111"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
