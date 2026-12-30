import type { ReactNode } from 'react';
import { QUESTION_MS, TIERS, ZONES, tierLabel, type Tier } from '@stellar/shared';
import { Planet } from './Planet';
import { Rocket } from './Rocket';

const point = (angle: number, r: number) => {
  const a = ((angle - 90) * Math.PI) / 180;
  return `${(60 + r * Math.cos(a)).toFixed(1)} ${(60 + r * Math.sin(a)).toFixed(1)}`;
};
const TICKS = Array.from({ length: 21 }, (_, i) => i)
  .map((i) => `M${point(i * 15 - 150, 50)}L${point(i * 15 - 150, i % 5 ? 45 : 40)}`)
  .join('');
/** Les trois dernières secondes, en rouge sur le cadran. */
const RED = `M${point(-150, 47)}A47 47 0 0 1 ${point(-105, 47)}`;

/** Le chrono : un cadran d'avion, de 20 à 0 seconde. */
export function Dial({ left }: { left: number }) {
  const seconds = Math.ceil(left / 1000);
  const angle = Math.min(1, left / QUESTION_MS) * 300 - 150;
  return (
    <div
      className="dial"
      data-low={seconds <= 3}
      role="progressbar"
      aria-label="Temps restant"
      aria-valuemin={0}
      aria-valuemax={20}
      aria-valuenow={seconds}
      aria-valuetext={`${seconds} secondes`}
    >
      <svg viewBox="0 0 120 120" aria-hidden focusable="false">
        <circle cx="60" cy="60" r="60" fill="#16213F" />
        <circle cx="60" cy="60" r="54" fill="#FBF6E6" />
        <path d={RED} fill="none" stroke="#D0392B" strokeWidth="9" />
        <path d={TICKS} stroke="#16213F" strokeWidth="2.200" />
        <g transform={`rotate(${angle.toFixed(1)} 60 60)`}>
          <path fill="#D0392B" d="M57 66 59 17H61L63 66Z" />
        </g>
        <circle cx="60" cy="60" r="7" fill="#16213F" />
        <text x="60" y="97" textAnchor="middle" className="dial-number">
          {seconds}
        </text>
      </svg>
    </div>
  );
}

/** Niveau de rareté : son nom, et autant de voyants allumés que de crans franchis (six en tout). */
export function Rarity({ tier }: { tier: Tier }) {
  const level = Math.min(6, TIERS.findIndex((t) => t.id === tier) + 1);
  return (
    <span className="rarity" data-secret={tier === 'wow'}>
      <span className="lamps" aria-hidden>
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <i key={i} data-on={i <= level} />
        ))}
      </span>
      <span>
        <span className="sr-only">Rareté : </span>
        {tierLabel(tier)}
      </span>
    </span>
  );
}

/** La route, de la Terre à Voyager 1, avec le vaisseau à sa place. */
export function Route({ score, skin }: { score: number; skin: string }) {
  const end = ZONES[ZONES.length - 1]!.score;
  return (
    <div className="route" aria-hidden>
      <span>Terre</span>
      <div className="track">
        {ZONES.map((z) => (
          <i key={z.id} data-on={score >= z.score} style={{ left: `${(z.score / end) * 100}%` }} />
        ))}
        <div className="ship" style={{ left: `${Math.min(1, score / end) * 100}%` }}>
          <Rocket skin={skin} flying />
        </div>
      </div>
      <span>Voyager 1</span>
    </div>
  );
}

/** Un hublot : on y voit une étape du voyage, ou le volet fermé. */
export function Porthole({ zone, closed = false }: { zone: string; closed?: boolean }) {
  return (
    <span className="porthole" data-closed={closed} aria-hidden>
      {!closed && <Planet id={zone} className={zone === 'sol' ? 'fill' : undefined} />}
    </span>
  );
}

export function Source({ source }: { source: { title: string; url: string } }): ReactNode {
  return (
    <p className="source">
      Source :{' '}
      <a href={source.url} target="_blank" rel="noopener noreferrer">
        {source.title}
      </a>
    </p>
  );
}
