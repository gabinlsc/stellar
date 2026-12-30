import type { ReactNode } from 'react';
import { Copilot } from './Copilot';
import { Planet } from './Planet';
import { Rocket } from './Rocket';

/** Étoiles placées une fois pour toutes, à droite : jamais derrière un texte. */
const STARS = Array.from({ length: 34 }, (_, i) => ({
  x: 700 + ((i * 157 + 31) % 500),
  y: (i * i * 37 + i * 111 + 17) % 250,
  r: i % 9 === 0 ? 2.2 : i % 3 === 0 ? 1.5 : 1,
}));

/** Ce qu'on voit dehors : le pas de tir, la Terre qui s'éloigne, puis chaque étape jusqu'à Voyager 1. */
export function Sky({
  zone,
  ship,
  empty = false,
}: {
  zone: string | null;
  ship?: string | undefined;
  empty?: boolean;
}) {
  const ground = zone === null;
  const near = zone === 'atmosphere' || zone === 'iss';
  return (
    <>
      <svg
        className="sky"
        viewBox="0 0 1200 260"
        preserveAspectRatio="xMaxYMax slice"
        aria-hidden
        focusable="false"
      >
        <path fill={ground ? '#2C5F85' : near ? '#1D3764' : '#131B38'} d="M0 0H1200V260H0Z" />
        {ground ? (
          <>
            <path fill="#386786" d="M0 170Q160 120 330 162T700 152T1200 158V260H0Z" />
            <path fill="#3F6E48" d="M0 224Q600 180 1200 224V260H0Z" />
          </>
        ) : (
          <g key={zone} className="stars" fill="#F6EFD8">
            {STARS.map((s) => (
              <circle
                key={s.x}
                cx={s.x}
                cy={s.y}
                r={s.r}
                className={s.x < 1000 ? 'near-text' : undefined}
              />
            ))}
          </g>
        )}
        {near && (
          <>
            <ellipse cx="600" cy="1900" rx="4200" ry="1716" fill="#2F6C97" />
            <ellipse cx="600" cy="1900" rx="4180" ry="1700" fill="#235C89" />
            <path
              fill="#356F55"
              d="M760 260C780 226 900 212 980 232C1010 240 1030 250 1036 260ZM60 260C110 222 230 206 310 220C370 230 350 250 390 260Z"
            />
            <path
              stroke="#BFE0EE"
              strokeWidth="6"
              strokeLinecap="round"
              d="M720 236H800M1060 244H1130M690 250H750"
            />
          </>
        )}
      </svg>
      {zone !== 'atmosphere' && !empty && (
        <div key={zone ?? 'sol'} className="approach" data-ground={ground}>
          <Planet id={ground ? 'tour' : zone} />
          {ground && <Rocket className="docked" skin={ship} />}
        </div>
      )}
    </>
  );
}

/** Accueil : on vient de décoller, la Terre est tout en bas du pare-brise. */
export function Horizon() {
  return (
    <svg
      className="horizon"
      viewBox="0 0 1200 90"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden
      focusable="false"
    >
      <ellipse cx="600" cy="2290" rx="7000" ry="2290" fill="#5DB1DC" fillOpacity=".5" />
      <ellipse cx="600" cy="2302" rx="7000" ry="2290" fill="#3C8FC4" />
      <path
        fill="#6FB36A"
        d="M60 90C120 44 250 30 330 40C400 48 380 76 430 90ZM640 90C680 58 800 44 890 62C930 70 950 82 956 90Z"
      />
      <path
        stroke="#EAF5FA"
        strokeWidth="7"
        strokeLinecap="round"
        d="M470 44H560M510 60H640M1010 62H1100M150 70H220"
      />
    </svg>
  );
}

/** Le pare-brise de la cabine, avec le ciel derrière et le copilote sur le tableau de bord. */
export function Windshield({
  zone,
  size = 'page',
  cat = true,
  sky,
  ship,
  children,
}: {
  /** Étape visible dehors (identifiant de zone), null : encore sur le pas de tir. */
  zone: string | null;
  size?: 'page' | 'hero' | 'play';
  cat?: boolean;
  /** Remplace le ciel habituel. */
  sky?: ReactNode;
  /** Apparence du vaisseau qui attend sur le pas de tir. */
  ship?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <div className={`windshield windshield-${size}`}>
      {sky ?? <Sky zone={zone} ship={ship} />}
      <span className="strut strut-left" aria-hidden />
      <span className="strut strut-right" aria-hidden />
      <div className="inner hud">{children}</div>
      {cat && <Copilot />}
    </div>
  );
}

/** Une page vue du siège du pilote : le titre dans le pare-brise, le contenu sur le tableau de bord. */
export function Deck({
  title,
  intro,
  zone,
  ship,
  children,
}: {
  title: ReactNode;
  intro?: ReactNode;
  zone: string | null;
  ship?: string | undefined;
  children: ReactNode;
}) {
  return (
    <>
      <Windshield zone={zone} ship={ship}>
        <h1>{title}</h1>
        {intro && <p>{intro}</p>}
      </Windshield>
      <div className="inner console">{children}</div>
    </>
  );
}

/** En attendant le serveur : la cabine est là, les instruments s'allument. */
export function Warming() {
  return (
    <div aria-busy="true">
      <Windshield zone="geo" />
      <div className="inner console">
        <p role="status">Allumage des instruments…</p>
      </div>
    </div>
  );
}
