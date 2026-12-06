'use client';

import type { DuelHistoryRow, DuelPick, DuelView } from '@stellar/shared';
import {
  DUEL_QUESTIONS,
  MAX_ANSWER_LENGTH,
  MIN_ATTEMPT_GAP_MS,
  QUESTION_MS,
} from '@stellar/shared';
import {
  Check,
  Copy,
  Dices,
  LogOut,
  Share2,
  SkipForward,
  Swords,
  Timer,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { SITE_URL } from '@/lib/legal';
import { useDuelFeed } from '@/lib/realtime';
import { themeLabel } from '@/lib/themes';
import { toast, toastError } from '@/lib/toast';
import { useStellar } from './StellarProvider';
import { TierBadge } from './TierBadge';

/** Compte à rebours local, recalé à chaque vue reçue du serveur. */
function useLeft(ms: number, key: string): number {
  const [left, setLeft] = useState(ms);
  useEffect(() => {
    const start = performance.now();
    setLeft(ms);
    const t = setInterval(() => setLeft(Math.max(0, ms - (performance.now() - start))), 100);
    return () => clearInterval(t);
  }, [ms, key]);
  return left;
}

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

  if (!me) return <div className="card h-64 animate-pulse" aria-busy="true" />;
  if (!isProfile) {
    return (
      <section className="card flex flex-col gap-3 p-5">
        <h2 className="text-2xl">Réservé aux profils glsc.fr</h2>
        <p>
          En duel, ton adversaire voit ton pseudo : les duels demandent un profil glsc.fr.
          Connecte-toi sur glsc.fr, puis reviens ici.
        </p>
        {me.glsc && (
          <a className="btn btn-banana self-start" href={me.glsc.profileUrl}>
            Mon profil glsc.fr
          </a>
        )}
      </section>
    );
  }
  if (!loaded) return <div className="card h-64 animate-pulse" aria-busy="true" />;

  const live =
    duel && (duel.status === 'waiting' || duel.status === 'asking' || duel.status === 'reveal');
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-center gap-2 text-sm" role="status">
        {connected ? (
          <Wifi className="h-4 w-4" strokeWidth={3} aria-hidden />
        ) : (
          <WifiOff className="h-4 w-4" strokeWidth={3} aria-hidden />
        )}
        {connected ? 'Temps réel connecté' : 'Connexion au temps réel…'}
      </p>
      {duel && live ? (
        <LiveDuel duel={duel} setDuel={setDuel} busy={busy} act={act} />
      ) : duel?.status === 'finished' ? (
        <Final duel={duel} onBack={() => setDuel(null)} />
      ) : (
        <Lobby
          code={code}
          busy={busy}
          onInvite={() => act(inviteDuel)}
          onRandom={() => act(randomDuel)}
          onJoin={() => act(() => joinDuel(code!))}
          cancelled={duel?.status === 'cancelled'}
        />
      )}
    </div>
  );
}

function Lobby({
  code,
  busy,
  cancelled,
  onInvite,
  onRandom,
  onJoin,
}: {
  code: string | null;
  busy: boolean;
  cancelled: boolean;
  onInvite: () => void;
  onRandom: () => void;
  onJoin: () => void;
}) {
  const [history, setHistory] = useState<DuelHistoryRow[]>([]);
  useEffect(() => {
    fetchDuelHistory().then(setHistory).catch(toastError);
  }, []);
  return (
    <>
      {cancelled && (
        <p className="card bg-peach p-4 font-bold" role="status">
          Duel annulé : personne n’est venu à temps.
        </p>
      )}
      {code && (
        <section className="card flex flex-col gap-3 bg-banana p-5" aria-labelledby="invited">
          <h2 id="invited" className="text-2xl">
            On te défie !
          </h2>
          <p>
            Accepte, et le duel démarre aussitôt : une manche du jour, 7 questions, en même temps.
          </p>
          <button className="btn btn-mint self-start" disabled={busy} onClick={onJoin}>
            <Swords className="h-5 w-5" strokeWidth={3} aria-hidden /> Accepter le défi
          </button>
        </section>
      )}
      <section className="card flex flex-col gap-4 p-5" aria-labelledby="new-duel">
        <h2 id="new-duel" className="text-2xl">
          Nouveau duel
        </h2>
        <p>
          Une manche du jour rejouée à deux, en même temps. Une réponse rare et rapide rapporte
          plus. Ce duel ne compte pas pour le classement du jour, et il n’y a rien à parier.
        </p>
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-banana" disabled={busy} onClick={onInvite}>
            <Swords className="h-5 w-5" strokeWidth={3} aria-hidden /> Défier un ami
          </button>
          <button className="btn btn-sky" disabled={busy} onClick={onRandom}>
            <Dices className="h-5 w-5" strokeWidth={3} aria-hidden /> Adversaire au hasard
          </button>
        </div>
      </section>
      {history.length > 0 && (
        <section className="card flex flex-col gap-3 p-5" aria-labelledby="past">
          <h2 id="past" className="text-2xl">
            Mes derniers duels
          </h2>
          <ul className="flex flex-col gap-2">
            {history.map((h) => (
              <li
                key={h.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border-3 border-ink bg-white p-3"
              >
                <span className="font-bold">
                  {h.result === 'won' ? 'Victoire' : h.result === 'lost' ? 'Défaite' : 'Égalité'}
                </span>
                <span className="flex-1">contre {h.opponent}</span>
                <span className="tabular-nums">
                  {h.mine} – {h.theirs}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Scoreboard({ duel }: { duel: DuelView }) {
  const side = (s: DuelView['me'] | null, mine: boolean) => (
    <div
      className={`flex flex-1 flex-col gap-1 rounded-xl border-3 border-ink p-3 text-ink shadow-pop-sm ${mine ? 'bg-banana' : 'bg-white'}`}
    >
      <p className="font-bold">
        {s ? s.name : 'En attente…'}
        {mine && <span className="sr-only"> (toi)</span>}
      </p>
      <p className="font-display text-2xl font-bold tabular-nums">{s?.score ?? 0}</p>
      {s && duel.status === 'asking' && duel.question && (
        <p className="text-sm">{s.done ? 'A terminé la question' : 'Réfléchit…'}</p>
      )}
      {s && !mine && !s.online && <p className="text-sm">Déconnecté pour l’instant</p>}
    </div>
  );
  return (
    <div className="flex gap-3" aria-label="Scores">
      {side(duel.me, true)}
      {side(duel.opponent, false)}
    </div>
  );
}

function LiveDuel({
  duel,
  setDuel,
  busy,
  act,
}: {
  duel: DuelView;
  setDuel: (d: DuelView) => void;
  busy: boolean;
  act: (fn: () => Promise<DuelView | null>) => void;
}) {
  const key = `${duel.id}:${duel.status}:${duel.position}`;
  const phaseMs =
    duel.status === 'asking' && duel.startsInMs > 0 ? duel.startsInMs : duel.remainingMs;
  const left = useLeft(phaseMs, `${key}:${duel.startsInMs > 0}:${phaseMs}`);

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
      className="btn self-start"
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
      <LogOut className="h-5 w-5" strokeWidth={3} aria-hidden />
      {duel.status === 'waiting' ? 'Annuler' : 'Abandonner'}
    </button>
  );

  if (duel.status === 'waiting') {
    const link = duel.code ? `${SITE_URL}/duel?code=${duel.code}` : null;
    return (
      <section className="card flex flex-col gap-4 p-5" aria-labelledby="wait">
        <h2 id="wait" className="text-2xl">
          {duel.kind === 'invite'
            ? 'Défi envoyé : en attente de ton ami'
            : 'Recherche d’un adversaire…'}
        </h2>
        {link && (
          <>
            <p>Envoie ce lien (ou le code) à ton ami : le duel démarre dès qu’il l’accepte.</p>
            <p className="flex flex-wrap items-center gap-3">
              <code className="rounded-xl border-3 border-ink bg-white px-3 py-2 text-xl font-bold tracking-widest">
                {duel.code}
              </code>
              <button
                className="btn"
                onClick={() => {
                  if (typeof navigator.share === 'function') {
                    navigator
                      .share({ text: 'Un duel sur STELLAR ?', url: link })
                      .catch(() => undefined);
                  } else {
                    navigator.clipboard
                      .writeText(link)
                      .then(() => toast('Lien copié'))
                      .catch(() => toast(link));
                  }
                }}
              >
                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
                  <Share2 className="h-5 w-5" strokeWidth={3} aria-hidden />
                ) : (
                  <Copy className="h-5 w-5" strokeWidth={3} aria-hidden />
                )}
                Partager le lien
              </button>
            </p>
          </>
        )}
        <p className="text-sm">Expire dans {Math.ceil(left / 60_000)} min.</p>
        {leave}
      </section>
    );
  }

  if (duel.status === 'asking' && !duel.question) {
    return (
      <section className="flex flex-col gap-4" aria-labelledby="go">
        <Scoreboard duel={duel} />
        <div className="card flex flex-col items-center gap-2 p-8">
          <h2 id="go" className="text-2xl">
            {duel.position === 1 ? `Contre ${duel.opponent?.name ?? '…'} !` : 'Question suivante'}
          </h2>
          <p className="font-display text-5xl font-bold tabular-nums" aria-live="polite">
            {Math.max(1, Math.ceil(left / 1000))}
          </p>
        </div>
      </section>
    );
  }

  if (duel.status === 'reveal') {
    const last = duel.history[duel.history.length - 1];
    return (
      <section className="flex flex-col gap-4" aria-labelledby="reveal">
        <Scoreboard duel={duel} />
        <div className="card flex flex-col gap-3 p-5">
          <h2 id="reveal" className="text-2xl">
            Question {duel.position} sur {DUEL_QUESTIONS}
          </h2>
          {last && (
            <>
              <p>{last.prompt}</p>
              <Picks mine={last.mine} theirs={last.theirs} opponent={duel.opponent?.name ?? ''} />
            </>
          )}
          <p className="text-sm">
            {duel.position < DUEL_QUESTIONS ? 'Question suivante' : 'Résultat'} dans{' '}
            {Math.max(1, Math.ceil(left / 1000))} s
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="prompt">
      <Scoreboard duel={duel} />
      <Question duel={duel} left={left} setDuel={setDuel} />
      {leave}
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
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'bad' | 'good'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const lastSent = useRef(0);
  useEffect(() => {
    setText('');
    setFeedback(null);
    input.current?.focus();
  }, [duel.id, q.position]);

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
  const seconds = Math.ceil(left / 1000);
  const done = duel.me.done;

  return (
    <div className="card flex flex-col gap-4 p-5">
      <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
        <span>
          Question {q.position} sur {DUEL_QUESTIONS}
        </span>
        <span className="rounded-full border-3 border-ink bg-lilac px-3 py-0.5">
          {themeLabel(q.theme)}
        </span>
      </p>
      <h2 id="prompt" className="text-2xl sm:text-3xl">
        {q.prompt}
      </h2>
      <div className="flex items-center gap-3">
        <Timer className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
        <div
          className="h-4 flex-1 overflow-hidden rounded-full border-3 border-ink bg-white"
          role="progressbar"
          aria-label="Temps restant"
          aria-valuemin={0}
          aria-valuemax={20}
          aria-valuenow={seconds}
          aria-valuetext={`${seconds} secondes`}
        >
          <div
            className={`h-full ${seconds <= 3 ? 'bg-coral' : 'bg-mint'}`}
            style={{ width: `${Math.round((left / QUESTION_MS) * 100)}%` }}
          />
        </div>
        <span className="w-10 text-right font-display text-xl font-bold tabular-nums" aria-hidden>
          {seconds}
        </span>
      </div>
      {done ? (
        <p className="font-bold" role="status">
          {feedback?.tone === 'good' ? feedback.text : 'C’est noté.'} On attend{' '}
          {duel.opponent?.done ? 'le dévoilement' : (duel.opponent?.name ?? 'ton adversaire')}…
        </p>
      ) : (
        <form
          className="flex flex-col gap-3 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            send(async () => {
              if (!text.trim()) return;
              const wait = lastSent.current + MIN_ATTEMPT_GAP_MS + 50 - Date.now();
              if (wait > 0) await new Promise((r) => setTimeout(r, wait));
              lastSent.current = Date.now();
              const r = await answerDuel(duel.id, text);
              if (r.verdict === 'accepted')
                setFeedback({ tone: 'good', text: `${r.label} : bien vu !` });
              else if (r.verdict === 'refused') {
                setFeedback({
                  tone: 'bad',
                  text: `Pas dans notre liste. Essaie encore (${r.duel.attemptsLeft} essai${r.duel.attemptsLeft > 1 ? 's' : ''}).`,
                });
                setText('');
                input.current?.focus();
              }
              setDuel(r.duel);
            });
          }}
        >
          <label htmlFor="duel-answer" className="sr-only">
            Ta réponse
          </label>
          <input
            id="duel-answer"
            ref={input}
            className="min-h-11 flex-1 rounded-xl border-3 border-ink bg-white px-3 text-lg"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={MAX_ANSWER_LENGTH}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            placeholder="Ta réponse…"
          />
          <button className="btn btn-banana" type="submit" disabled={busy || left <= 0}>
            <Check className="h-5 w-5" strokeWidth={3} aria-hidden /> Valider
          </button>
          <button
            className="btn"
            type="button"
            disabled={busy}
            onClick={() => send(async () => setDuel(await passDuel(duel.id)))}
          >
            <SkipForward className="h-5 w-5" strokeWidth={3} aria-hidden /> Passer
          </button>
        </form>
      )}
      <p
        aria-live="polite"
        className={`min-h-6 font-bold ${feedback?.tone === 'bad' ? 'text-red-800' : ''}`}
      >
        {!done && feedback?.text}
      </p>
    </div>
  );
}

function Picks({ mine, theirs, opponent }: { mine: DuelPick; theirs: DuelPick; opponent: string }) {
  const one = (who: string, p: DuelPick) => (
    <li className="flex flex-wrap items-center gap-2">
      <span className="w-28 font-bold">{who}</span>
      <span className="min-w-0 flex-1">{p.label ?? '—'}</span>
      {p.tier && <TierBadge tier={p.tier} small />}
      <span className="tabular-nums">+{p.points}</span>
    </li>
  );
  return (
    <ul className="flex flex-col gap-1">
      {one('Toi', mine)}
      {one(opponent, theirs)}
    </ul>
  );
}

function Final({ duel, onBack }: { duel: DuelView; onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const title =
    duel.result === 'won' ? 'Victoire !' : duel.result === 'lost' ? 'Défaite…' : 'Égalité parfaite';
  return (
    <section className="flex flex-col gap-4" aria-labelledby="final">
      <div className={`card flex flex-col gap-2 p-5 ${duel.result === 'won' ? 'bg-mint' : ''}`}>
        <h2 id="final" ref={heading} tabIndex={-1} className="text-3xl">
          {title}
        </h2>
        {duel.forfeit && (
          <p>
            {duel.forfeit === 'me'
              ? 'Tu as abandonné ce duel.'
              : `${duel.opponent?.name ?? 'Ton adversaire'} a abandonné.`}
          </p>
        )}
        <p className="font-display text-2xl font-bold tabular-nums">
          {duel.me.score} – {duel.opponent?.score ?? 0}
        </p>
        <p className="text-sm">Pour la gloire : un duel ne rapporte ni ne coûte aucun crédit.</p>
      </div>
      {duel.history.length > 0 && (
        <ol className="card flex flex-col gap-3 p-5" aria-label="Questions du duel">
          {duel.history.map((h) => (
            <li key={h.position} className="flex flex-col gap-1">
              <p className="font-bold">
                {h.position}. {h.prompt}
              </p>
              <Picks mine={h.mine} theirs={h.theirs} opponent={duel.opponent?.name ?? ''} />
            </li>
          ))}
        </ol>
      )}
      <button className="btn btn-banana self-start" onClick={onBack}>
        <Swords className="h-5 w-5" strokeWidth={3} aria-hidden /> Nouveau duel
      </button>
    </section>
  );
}
