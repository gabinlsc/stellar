import Link from 'next/link';
import { HomeHero } from '@/components/HomeHero';
import { Planet } from '@/components/Planet';
import { Horizon, Windshield } from '@/components/Windshield';
import { VIRTUAL_NOTICE } from '@/lib/legal';

/** Là où mènent sept réponses de même rareté (30 %, 4 % puis 0,3 % des joueurs), avec le barème du jeu. */
const EXAMPLES = [
  { answer: 'Pomme', zone: 'lune', reach: 'jusqu’à la Lune' },
  { answer: 'Grenade', zone: 'asteroides', reach: 'jusqu’aux astéroïdes' },
  { answer: 'Ramboutan', zone: 'pluton', reach: 'jusqu’à Pluton' },
];

export default function Home() {
  return (
    <main>
      <Windshield zone="atmosphere" size="hero" sky={<Horizon />}>
        <div className="pitch">
          <h1>Plus ta réponse est rare, plus tu vas loin</h1>
          <p>Le jeu quotidien de culture générale, à bord d’une fusée.</p>
        </div>
        <figure className="examples">
          <figcaption>« Cite un fruit. » Sept réponses de ce genre t’emmènent…</figcaption>
          <svg className="few-stars" viewBox="0 0 300 90" aria-hidden focusable="false">
            <g fill="#F6EFD8">
              <circle cx="14" cy="58" r="1.6" />
              <circle cx="52" cy="22" r="2.6" />
              <circle cx="98" cy="44" r="1.4" />
              <circle cx="150" cy="10" r="2" />
              <circle cx="176" cy="46" r="1.4" />
              <circle cx="248" cy="20" r="2.6" />
            </g>
          </svg>
          <ol>
            {EXAMPLES.map((e) => (
              <li key={e.zone}>
                <Planet id={e.zone} />
                <strong>{e.answer}</strong>
                <span>{e.reach}</span>
              </li>
            ))}
          </ol>
        </figure>
      </Windshield>
      <div className="inner console home">
        <HomeHero />
        <div className="stack">
          <p>
            Chaque jour à minuit, trois manches de sept questions. Tu as 20 secondes pour chacune,
            les fautes de frappe passent, et seule ta meilleure manche compte.{' '}
            <Link href="/comment-jouer">Comment jouer</Link>
          </p>
          <p className="muted small">{VIRTUAL_NOTICE}</p>
        </div>
      </div>
    </main>
  );
}
