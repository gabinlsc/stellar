'use client';

import type { ProgressView } from '@stellar/shared';
import { CARD_KINDS, CHEST_PRICE, SKINS, SKIN_PRICE, type CardKind } from '@stellar/shared';
import { Check, Gift, Lock, Sparkles, Star } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { VIRTUAL_NOTICE } from '@/lib/legal';
import { buySkin, equipSkin, fetchProgress, openChest } from '@/lib/api';
import { toast, toastError } from '@/lib/toast';
import { Rocket } from './Rocket';
import { useStellar } from './StellarProvider';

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

  if (!me) return <div className="card h-64 animate-pulse" aria-busy="true" />;
  if (!me.user) {
    return (
      <section className="card flex flex-col gap-3 p-5">
        <h2 className="text-2xl">Ton hangar t’attend</h2>
        <p>
          Joue une première manche pour ouvrir ton hangar : crédits, quêtes, vaisseaux et
          collection.
        </p>
        <Link className="btn btn-banana self-start" href="/jouer">
          Jouer
        </Link>
      </section>
    );
  }
  if (!p) return <div className="card h-64 animate-pulse" aria-busy="true" />;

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
    <div className="flex flex-col gap-6">
      <section className="card flex flex-wrap items-center gap-4 p-5" aria-labelledby="credits">
        <Rocket className="h-16 w-16" skin={p.skin} />
        <div className="flex-1">
          <h2 id="credits" className="text-2xl">
            {p.credits} crédit{p.credits > 1 ? 's' : ''}
          </h2>
          <p className="text-sm">{VIRTUAL_NOTICE}</p>
        </div>
      </section>

      <section className="card flex flex-col gap-3 p-5" aria-labelledby="quests">
        <h2 id="quests" className="text-2xl">
          Quêtes du jour
        </h2>
        <p className="text-sm">Les mêmes pour tout le monde, renouvelées chaque nuit à minuit.</p>
        <ul className="flex flex-col gap-2">
          {p.quests.map((q) => (
            <li
              key={q.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border-3 border-ink bg-white p-3"
            >
              {q.done ? (
                <Check className="h-5 w-5" strokeWidth={3} aria-hidden />
              ) : (
                <Star className="h-5 w-5" strokeWidth={3} aria-hidden />
              )}
              <span className="flex-1 font-bold">{q.label}</span>
              <span className="tabular-nums">
                {q.done ? 'Accomplie' : `${q.progress} / ${q.goal}`}
                <span className="sr-only">{q.done ? '' : ' (en cours)'}</span>
              </span>
              <span className="text-sm">+{q.reward} crédits</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card flex flex-col gap-3 p-5" aria-labelledby="ships">
        <h2 id="ships" className="text-2xl">
          Vaisseaux
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn btn-banana"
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
            <Gift className="h-5 w-5" strokeWidth={3} aria-hidden /> Ouvrir un coffre ({CHEST_PRICE}{' '}
            crédits)
          </button>
          <p className="text-sm">Un vaisseau au hasard parmi ceux qui te manquent.</p>
        </div>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {SKINS.map((s) => {
            const has = owned.has(s.id);
            const on = p.skin === s.id;
            return (
              <li
                key={s.id}
                className={`flex flex-col items-center gap-2 rounded-xl border-3 border-ink p-3 ${on ? 'bg-banana' : 'bg-white'}`}
              >
                <Rocket className={`h-14 w-14 ${has ? '' : 'opacity-50'}`} skin={s.id} />
                <p className="text-center font-bold">{s.name}</p>
                <p className="text-xs">{RARITY[s.rarity]}</p>
                {on ? (
                  <p className="text-sm font-bold">À bord</p>
                ) : has ? (
                  <button
                    className="btn !min-h-9 !py-1 text-sm"
                    disabled={busy}
                    onClick={() => act(async () => setP(await equipSkin(s.id)))}
                  >
                    Embarquer<span className="sr-only"> sur {s.name}</span>
                  </button>
                ) : (
                  <button
                    className="btn !min-h-9 !py-1 text-sm"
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

      <section className="card flex flex-col gap-3 p-5" aria-labelledby="achievements">
        <h2 id="achievements" className="text-2xl">
          Succès ({earned} sur {p.achievements.length})
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {p.achievements.map((a) => (
            <li
              key={a.id}
              className={`flex gap-3 rounded-xl border-3 border-ink p-3 ${a.earnedAt ? 'bg-mint' : 'bg-white'}`}
            >
              {a.earnedAt ? (
                <Sparkles className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
              ) : (
                <Lock className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
              )}
              <div>
                <p className="font-bold">
                  {a.label}
                  <span className="sr-only">{a.earnedAt ? ' (obtenu)' : ' (à obtenir)'}</span>
                </p>
                <p className="text-sm">
                  {a.description} +{a.reward} crédits
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card flex flex-col gap-3 p-5" aria-labelledby="collection">
        <h2 id="collection" className="text-2xl">
          Collection ({cards} sur {p.cards.length})
        </h2>
        {(Object.keys(CARD_KINDS) as CardKind[]).map((kind) => (
          <div key={kind} className="flex flex-col gap-2">
            <h3 className="text-xl">{CARD_KINDS[kind]}</h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              {p.cards
                .filter((c) => c.kind === kind)
                .map((c) => (
                  <li
                    key={c.id}
                    className={`flex flex-col gap-1 rounded-xl border-3 border-ink p-3 ${c.unlockedAt ? 'bg-night text-cream' : 'bg-white'}`}
                  >
                    <p className="font-bold">
                      {c.unlockedAt ? '' : '🔒 '}
                      {c.name}
                    </p>
                    {c.fact && c.source ? (
                      <>
                        <p className="text-sm">{c.fact}</p>
                        <a
                          className="text-xs underline"
                          href={c.source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Source : {c.source.title}
                        </a>
                      </>
                    ) : (
                      <p className="text-sm">{c.unlock}</p>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
