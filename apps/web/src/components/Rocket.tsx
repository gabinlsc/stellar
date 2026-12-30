import { skinById } from '@stellar/shared';

/** Le vaisseau, aux couleurs de l'apparence choisie. Décoratif : masqué aux lecteurs d'écran. */
export function Rocket({
  className,
  skin = 'classique',
  flying = false,
}: {
  className?: string;
  skin?: string | undefined;
  /** Moteurs allumés. */
  flying?: boolean;
}) {
  const c = skinById(skin).colors;
  return (
    <svg viewBox="0 0 64 100" className={className} aria-hidden focusable="false">
      {flying && (
        <>
          <path d="M22 76Q32 118 42 76Z" fill={c.flame} />
          <path d="M27 76Q32 98 37 76Z" fill="#FFE9A8" />
        </>
      )}
      <path d="M17 46L4 70V84L21 74ZM47 46L60 70V84L43 74Z" fill={c.fins} />
      <path
        d="M32 2C44 14 49 30 49 47C49 60 46 70 42 77H22C18 70 15 60 15 47C15 30 20 14 32 2Z"
        fill={c.body}
      />
      <path d="M32 2C38 8 42.500 15 45.300 23H18.700C21.500 15 26 8 32 2Z" fill={c.fins} />
      <path
        d="M32 2C44 14 49 30 49 47C49 60 46 70 42 77H36C42 58 42 24 32 2Z"
        fill="#16213F"
        fillOpacity=".18"
      />
      <circle cx="32" cy="41" r="10" fill="#16213F" fillOpacity=".4" />
      <circle cx="32" cy="41" r="7.500" fill={c.window} />
      <path d="M30 60H34V84H30Z" fill={c.fins} />
    </svg>
  );
}
