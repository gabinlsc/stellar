'use client';

import type { ProgressView } from '@stellar/shared';
import { CARD_KINDS, CHEST_PRICE, SKINS, SKIN_PRICE, type CardKind } from '@stellar/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { buySkin, equipSkin, fetchProgress, openChest } from '@/lib/api';
import { toast, toastError } from '@/lib/toast';
import { Porthole, Source } from './Instruments';
import { hasPlanet } from './Planet';
import { Rocket } from './Rocket';
import { useStellar } from './StellarProvider';
import { Deck, Warming, Windshield } from './Windshield';

const RARITY: Record<string, string> = {
  commune: 'Commune',
  rare: 'Rare',
  epique: 'Épique',
  legendaire: 'Légendaire',
};

/** Hangar : crédits, quêtes du jour, apparences du vaisseau, succès et collection. */
export function HangarScreen() {
  const { me } = useStellar();
  const [p, setP] = useState<ProgressView | null>(null);
  const [busy, setBusy] = useState(false);
  const userId = me?.user?.id;

  useEffect(() => {
    if (!userId) return;
    fetchProgress()
      .then((v) => {
        setP(v);
        for (const n of v.news) {
          toast(
            n.kind === 'card'
              ? `Nouvelle fiche : ${n.label}`
              : `${n.kind === 'quest' ? 'Quête' : 'Succès'} : ${n.label} (+${n.credits} crédits)`,
          );
        }
      })
      .catch(toastError);
  }, [userId]);

  if (!me) return <Warming />;
  if (!me.user) {
    return (
      <Deck title="Hangar" zone={null}>
        <h2>Ton hangar t’attend</h2>
        <p>Joue une première manche pour l’ouvrir : crédits, quêtes, vaisseaux et collection.</p>
        <Link className="btn btn-go" href="/jouer">
          Jouer
        </Link>
      </Deck>
    );
  }
  if (!p) return <Warming />;

  const act = (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    fn()
      .catch(toastError)
      .finally(() => setBusy(false));
  };
  const owned = new Set(p.skins);
  const earned = p.achievements.filter((a) => a.earnedAt).length;
  const cards = p.cards.filter((c) => c.unlockedAt).length;

  return (
    <>
      <Windshield zone={null} ship={p.skin}>
        <h1>Hangar</h1>
        <p>Ton vaisseau : {SKINS.find((s) => s.id === p.skin)?.name}</p>
      </Windshield>
      <div className="inner console">
        <section aria-labelledby="credits">
          <h2 id="credits">
            {p.credits} crédit{p.credits > 1 ? 's' : ''}
          </h2>
          <p>Ils se gagnent en jouant et servent seulement à changer de vaisseau.</p>
        </section>

        <section className="stack" aria-labelledby="quests">
          <h2 id="quests">Quêtes du jour</h2>
          <ul className="sheet lines">
            {p.quests.map((q) => (
              <li key={q.id} data-done={q.done}>
                <i className="lamp" data-on={q.done} aria-hidden />
                <span className="grow">{q.label}</span>
                <strong className="num">
                  {q.done ? 'Accomplie' : `${q.progress} sur ${q.goal}`}
                </strong>
                <span className="muted num">+{q.reward} crédits</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="stack" aria-labelledby="ships">
          <h2 id="ships">Vaisseaux</h2>
          <div className="row">
            <button
              className="btn btn-go"
              disabled={busy || p.credits < CHEST_PRICE || owned.size === SKINS.length}
              onClick={() =>
                act(async () => {
                  const r = await openChest();
                  const skin = SKINS.find((s) => s.id === r.skin)!;
                  toast(`Coffre ouvert : ${skin.name} (${RARITY[skin.rarity]}) !`);
                  setP(await fetchProgress());
                })
              }
            >
              Ouvrir un coffre ({CHEST_PRICE} crédits)
            </button>
            <p className="muted">Un vaisseau au hasard parmi ceux qui te manquent.</p>
          </div>
          <ul className="ships">
            {SKINS.map((s) => {
              const has = owned.has(s.id);
              const on = p.skin === s.id;
              return (
                <li key={s.id}>
                  <span className="pad">
                    <Rocket skin={s.id} />
                  </span>
                  <h3>{s.name}</h3>
                  <p className="muted">{RARITY[s.rarity]}</p>
                  {on ? (
                    <p className="aboard">À bord</p>
                  ) : has ? (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => act(async () => setP(await equipSkin(s.id)))}
                    >
                      Embarquer<span className="sr-only"> sur {s.name}</span>
                    </button>
                  ) : (
                    <button
                      className="btn"
                      disabled={busy || p.credits < SKIN_PRICE[s.rarity]}
                      onClick={() => act(async () => setP(await buySkin(s.id)))}
                    >
                      {SKIN_PRICE[s.rarity]} crédits
                      <span className="sr-only"> : débloquer {s.name}</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="stack" aria-labelledby="achievements">
          <h2 id="achievements">
            Succès ({earned} sur {p.achievements.length})
          </h2>
          <ul className="sheet lines achievements">
            {p.achievements.map((a) => (
              <li key={a.id}>
                <i className="lamp" data-on={!!a.earnedAt} aria-hidden />
                <div className="grow">
                  <strong>
                    {a.label}
                    <span className="sr-only">{a.earnedAt ? ' (obtenu)' : ' (à obtenir)'}</span>
                  </strong>
                  <p className="muted">
                    {a.description} +{a.reward} crédits
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="stack" aria-labelledby="collection">
          <h2 id="collection">
            Collection ({cards} sur {p.cards.length})
          </h2>
          {(Object.keys(CARD_KINDS) as CardKind[]).map((kind) => (
            <div key={kind} className="stack">
              <h3>{CARD_KINDS[kind]}</h3>
              <ul className="cards">
                {p.cards
                  .filter((c) => c.kind === kind)
                  .map((c) => (
                    <li key={c.id}>
                      {hasPlanet(c.id) && <Porthole zone={c.id} closed={!c.unlockedAt} />}
                      <div>
                        <h4>
                          {c.name}
                          <span className="sr-only">{c.unlockedAt ? '' : ' (à débloquer)'}</span>
                        </h4>
                        {c.fact && c.source ? (
                          <>
                            <p>{c.fact}</p>
                            <Source source={c.source} />
                          </>
                        ) : (
                          <p className="muted">{c.unlock}</p>
                        )}
                      </div>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
