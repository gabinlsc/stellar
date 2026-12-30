'use client';

import type { DuelHistoryRow, DuelPick, DuelView } from '@stellar/shared';
import { DUEL_QUESTIONS } from '@stellar/shared';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ApiError,
  answerDuel,
  fetchCurrentDuel,
  fetchDuel,
  fetchDuelHistory,
  inviteDuel,
  joinDuel,
  leaveDuel,
  passDuel,
  randomDuel,
} from '@/lib/api';
import { useCountdown } from '@/lib/countdown';
import { SITE_URL } from '@/lib/legal';
import { useDuelFeed } from '@/lib/realtime';
import { toast, toastError } from '@/lib/toast';
import { Rarity } from './Instruments';
import { QuestionConsole } from './QuestionConsole';
import { Rocket } from './Rocket';
import { useStellar } from './StellarProvider';
import { shipOf } from '@/lib/ship';
import { Deck, Sky, Warming, Windshield } from './Windshield';

/** Duels 1 contre 1 en temps réel (profils glsc.fr). */
export function DuelScreen() {
  const { me } = useStellar();
  const params = useSearchParams();
  const code = params.get('code')?.toUpperCase() ?? null;
  const [duel, setDuel] = useState<DuelView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const isProfile = me?.user?.kind === 'profile';
  const current = useRef<string | null>(null);
  current.current = duel?.id ?? null;

  const reload = useCallback(() => {
    const id = current.current;
    (id ? fetchDuel(id) : fetchCurrentDuel().then((r) => r.duel))
      .then((d) => {
        setDuel(d);
        setLoaded(true);
      })
      .catch(toastError);
  }, []);
  const onDuel = useCallback((d: DuelView) => {
    if (!current.current || current.current === d.id) setDuel(d);
  }, []);
  const connected = useDuelFeed(isProfile, onDuel, reload);

  useEffect(() => {
    if (isProfile) reload();
  }, [isProfile, reload]);

  const act = (fn: () => Promise<DuelView | null>) => {
    if (busy) return;
    setBusy(true);
    fn()
      .then((d) => setDuel(d))
      .catch(toastError)
      .finally(() => setBusy(false));
  };

  if (!me) return <Warming />;
  if (!isProfile) {
    return (
      <Deck title="Duel" zone="saturne">
        <h2>Réservé aux profils glsc.fr</h2>
        <p>
          Ton adversaire voit ton pseudo : il te faut donc un profil. Connecte-toi sur glsc.fr, puis
          reviens ici.
        </p>
        {me.glsc && (
          <a className="btn btn-go" href={me.glsc.profileUrl}>
            Mon profil glsc.fr
          </a>
        )}
      </Deck>
    );
  }
  if (!loaded) return <Warming />;

  const live =
    duel && (duel.status === 'waiting' || duel.status === 'asking' || duel.status === 'reveal');
  const link = (
    <p className="muted" role="status">
      {connected ? 'Temps réel connecté' : 'Connexion au temps réel…'}
    </p>
  );
  if (duel && live)
    return <LiveDuel duel={duel} setDuel={setDuel} busy={busy} act={act} link={link} />;
  if (duel?.status === 'finished') return <Final duel={duel} onBack={() => setDuel(null)} />;
  return (
    <Lobby
      code={code}
      busy={busy}
      onInvite={() => act(inviteDuel)}
      onRandom={() => act(randomDuel)}
      onJoin={() => act(() => joinDuel(code!))}
      cancelled={duel?.status === 'cancelled'}
      link={link}
    />
  );
}

function Lobby({
  code,
  busy,
  cancelled,
  onInvite,
  onRandom,
  onJoin,
  link,
}: {
  code: string | null;
  busy: boolean;
  cancelled: boolean;
  onInvite: () => void;
  onRandom: () => void;
  onJoin: () => void;
  link: ReactNode;
}) {
  const [history, setHistory] = useState<DuelHistoryRow[]>([]);
  useEffect(() => {
    fetchDuelHistory().then(setHistory).catch(toastError);
  }, []);
  return (
    <Deck
      title="Duel"
      intro="Sept questions à deux, en même temps. Rare et rapide rapporte plus."
      zone="saturne"
    >
      {cancelled && (
        <p role="status">
          <strong>Duel annulé : personne n’est venu à temps.</strong>
        </p>
      )}
      {code && (
        <section className="stack" aria-labelledby="invited">
          <h2 id="invited">On te défie !</h2>
          <p>Accepte, et le duel démarre aussitôt.</p>
          <button className="btn btn-go btn-big" disabled={busy} onClick={onJoin}>
            Accepter le défi
          </button>
        </section>
      )}
      <div className="row">
        <button
          className={`btn ${code ? '' : 'btn-go btn-big'}`}
          disabled={busy}
          onClick={onInvite}
        >
          Défier un ami
        </button>
        <button className="btn" disabled={busy} onClick={onRandom}>
          Adversaire au hasard
        </button>
      </div>
      <p>Le duel rejoue une manche du jour. Il ne compte pas pour le classement.</p>
      {link}
      {history.length > 0 && (
        <section className="stack" aria-labelledby="past">
          <h2 id="past">Mes derniers duels</h2>
          <ul className="sheet lines">
            {history.map((h) => (
              <li key={h.id}>
                <strong>
                  {h.result === 'won' ? 'Victoire' : h.result === 'lost' ? 'Défaite' : 'Égalité'}
                </strong>
                <span className="grow">contre {h.opponent}</span>
                <span className="num">
                  {h.mine} à {h.theirs}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Deck>
  );
}

/** La course, vue du pare-brise : deux vaisseaux, le plus avancé mène. */
function Race({ duel }: { duel: DuelView }) {
  const { me } = useStellar();
  const lead = Math.max(duel.me.score, duel.opponent?.score ?? 0, 1200);
  const lane = (s: DuelView['me'] | null, mine: boolean) => (
    <div className="lane">
      <p>
        <strong>
          {s ? s.name : 'En attente…'}
          {mine && <span className="sr-only"> (toi)</span>}
        </strong>
        <span className="lane-score">{s?.score ?? 0}</span>
      </p>
      <div className="lane-track" aria-hidden>
        <div className="ship" style={{ left: `${((s?.score ?? 0) / lead) * 100}%` }}>
          <Rocket skin={mine ? shipOf(me).skin : 'ciel'} flying />
        </div>
      </div>
      <p className="lane-state">
        {s && !mine && !s.online
          ? 'Déconnecté pour l’instant'
          : s && duel.status === 'asking' && duel.question
            ? s.done
              ? 'A terminé la question'
              : 'Réfléchit…'
            : ''}
      </p>
    </div>
  );
  return (
    <Windshield zone="geo" size="play" cat={false} sky={<Sky zone="geo" empty />}>
      <div className="race" role="group" aria-label="Scores">
        {lane(duel.me, true)}
        {lane(duel.opponent, false)}
      </div>
    </Windshield>
  );
}

function LiveDuel({
  duel,
  setDuel,
  busy,
  act,
  link,
}: {
  duel: DuelView;
  setDuel: (d: DuelView) => void;
  busy: boolean;
  link: ReactNode;
  act: (fn: () => Promise<DuelView | null>) => void;
}) {
  const key = `${duel.id}:${duel.status}:${duel.position}`;
  const phaseMs =
    duel.status === 'asking' && duel.startsInMs > 0 ? duel.startsInMs : duel.remainingMs;
  const left = useCountdown(phaseMs, `${key}:${duel.startsInMs > 0}:${phaseMs}`);

  // Fin de phase côté affichage : on redemande l'état (le serveur fait foi, même si le temps réel a raté un message).
  useEffect(() => {
    if (left > 0) return;
    const t = setTimeout(() => {
      fetchDuel(duel.id)
        .then(setDuel)
        .catch(() => undefined);
    }, 900);
    return () => clearTimeout(t);
  }, [left, duel.id, setDuel]);

  const leave = (
    <button
      className="btn"
      disabled={busy}
      onClick={() => {
        if (
          duel.status !== 'waiting' &&
          !window.confirm('Abandonner ? Ton adversaire gagnera ce duel.')
        )
          return;
        act(() => leaveDuel(duel.id));
      }}
    >
      {duel.status === 'waiting' ? 'Annuler' : 'Abandonner'}
    </button>
  );

  if (duel.status === 'waiting') {
    const url = duel.code ? `${SITE_URL}/duel?code=${duel.code}` : null;
    return (
      <>
        <Windshield zone="saturne">
          <h1>Duel</h1>
        </Windshield>
        <section className="inner console" aria-labelledby="wait">
          <h2 id="wait">
            {duel.kind === 'invite'
              ? 'Défi envoyé : en attente de ton ami'
              : 'Recherche d’un adversaire…'}
          </h2>
          {url && (
            <>
              <p>Envoie ce lien (ou le code) à ton ami : le duel démarre dès qu’il l’accepte.</p>
              <p className="row">
                <code className="code">{duel.code}</code>
                <button
                  className="btn btn-go"
                  onClick={() => {
                    if (typeof navigator.share === 'function') {
                      navigator
                        .share({ text: 'Un duel sur Stellar ?', url })
                        .catch(() => undefined);
                    } else {
                      navigator.clipboard
                        .writeText(url)
                        .then(() => toast('Lien copié'))
                        .catch(() => toast(url));
                    }
                  }}
                >
                  Partager le lien
                </button>
              </p>
            </>
          )}
          <p className="muted">Expire dans {Math.ceil(left / 60_000)} min.</p>
          {link}
          {leave}
        </section>
      </>
    );
  }

  if (duel.status === 'asking' && !duel.question) {
    return (
      <section aria-labelledby="go" data-playing>
        <Race duel={duel} />
        <div className="inner console countdown">
          <h2 id="go">
            {duel.position === 1 ? `Contre ${duel.opponent?.name ?? '…'} !` : 'Question suivante'}
          </h2>
          <p aria-live="polite">{Math.max(1, Math.ceil(left / 1000))}</p>
        </div>
      </section>
    );
  }

  if (duel.status === 'reveal') {
    const last = duel.history[duel.history.length - 1];
    return (
      <section aria-labelledby="reveal" data-playing>
        <Race duel={duel} />
        <div className="inner console">
          <h2 id="reveal">
            Question {duel.position} sur {DUEL_QUESTIONS}
          </h2>
          {last && (
            <div className="sheet stack">
              <p>{last.prompt}</p>
              <Picks mine={last.mine} theirs={last.theirs} opponent={duel.opponent?.name ?? ''} />
            </div>
          )}
          <p className="muted">
            {duel.position < DUEL_QUESTIONS ? 'Question suivante' : 'Résultat'} dans{' '}
            {Math.max(1, Math.ceil(left / 1000))} s
          </p>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="prompt" data-playing>
      <Race duel={duel} />
      <div className="inner console">
        <Question duel={duel} left={left} setDuel={setDuel} />
        {leave}
      </div>
    </section>
  );
}

function Question({
  duel,
  left,
  setDuel,
}: {
  duel: DuelView;
  left: number;
  setDuel: (d: DuelView) => void;
}) {
  const q = duel.question!;
  const [feedback, setFeedback] = useState<{ tone: 'bad' | 'good'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setFeedback(null), [duel.id, q.position]);

  const send = (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    fn()
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.code === 'too_fast') return;
        toastError(err);
      })
      .finally(() => setBusy(false));
  };

  if (duel.me.done) {
    return (
      <div className="stack">
        <p className="muted">
          Question {q.position} sur {DUEL_QUESTIONS}
        </p>
        <h2 id="prompt">{q.prompt}</h2>
        <p role="status">
          <strong>
            {feedback?.tone === 'good' ? feedback.text : 'C’est noté.'} On attend{' '}
            {duel.opponent?.done ? 'le dévoilement' : (duel.opponent?.name ?? 'ton adversaire')}…
          </strong>
        </p>
      </div>
    );
  }
  return (
    <QuestionConsole
      id="duel-answer"
      headingId="prompt"
      questionKey={`${duel.id}:${q.position}`}
      theme={q.theme}
      prompt={q.prompt}
      left={left}
      busy={busy}
      feedback={feedback?.text ?? null}
      run={send}
      onAnswer={async (text) => {
        const r = await answerDuel(duel.id, text);
        if (r.verdict === 'accepted') setFeedback({ tone: 'good', text: `${r.label} : bien vu !` });
        else if (r.verdict === 'refused') {
          setFeedback({
            tone: 'bad',
            text: `Pas dans notre liste. Essaie encore (${r.duel.attemptsLeft} essai${r.duel.attemptsLeft > 1 ? 's' : ''}).`,
          });
        }
        setDuel(r.duel);
        return r.verdict === 'refused';
      }}
      onPass={async () => setDuel(await passDuel(duel.id))}
    />
  );
}

function Picks({ mine, theirs, opponent }: { mine: DuelPick; theirs: DuelPick; opponent: string }) {
  const one = (who: string, p: DuelPick) => (
    <li>
      <span className="who">{who}</span>
      <strong className="grow">{p.label ?? 'Pas de réponse'}</strong>
      {p.tier && <Rarity tier={p.tier} />}
      <span className="num">+{p.points}</span>
    </li>
  );
  return (
    <ul className="lines">
      {one('Toi', mine)}
      {one(opponent, theirs)}
    </ul>
  );
}

function Final({ duel, onBack }: { duel: DuelView; onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const title =
    duel.result === 'won' ? 'Victoire !' : duel.result === 'lost' ? 'Défaite…' : 'Égalité parfaite';
  return (
    <section aria-labelledby="final">
      <Windshield zone={duel.result === 'won' ? 'voyager' : 'lune'}>
        <h2 id="final" ref={heading} tabIndex={-1} className="recap-title">
          {title}
        </h2>
        <p className="distance distance-final">
          {duel.me.score} à {duel.opponent?.score ?? 0}
        </p>
        {duel.forfeit && (
          <p>
            {duel.forfeit === 'me'
              ? 'Tu as abandonné ce duel.'
              : `${duel.opponent?.name ?? 'Ton adversaire'} a abandonné.`}
          </p>
        )}
      </Windshield>
      <div className="inner console">
        <button className="btn btn-go" onClick={onBack}>
          Nouveau duel
        </button>
        <p className="muted">Pour la gloire : un duel ne rapporte ni ne coûte aucun crédit.</p>
        {duel.history.length > 0 && (
          <ol className="duel-log" aria-label="Questions du duel">
            {duel.history.map((h) => (
              <li key={h.position} className="sheet stack">
                <p>{h.prompt}</p>
                <Picks mine={h.mine} theirs={h.theirs} opponent={duel.opponent?.name ?? ''} />
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
