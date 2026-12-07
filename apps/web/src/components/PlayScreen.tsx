'use client';

import type { DayView, EventView, PlayView, ProgressView, QuestionOutcome } from '@stellar/shared';
import {
  EVENT_MS,
  MAX_ANSWER_LENGTH,
  MIN_ATTEMPT_GAP_MS,
  QUESTION_MS,
  QUESTIONS_PER_ROUND,
  formatKm,
  scoreToKm,
  shareText,
  zoneOf,
} from '@stellar/shared';
import {
  Check,
  Flag,
  Lock,
  Play,
  RotateCcw,
  Share2,
  SkipForward,
  Timer,
  X,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  answerEvent,
  contestAnswer,
  enterOnDevice,
  fetchDay,
  fetchPlay,
  fetchProgress,
  nextQuestion,
  passQuestion,
  sendAnswer,
  startRound,
} from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { themeLabel } from '@/lib/themes';
import { SITE_URL } from '@/lib/legal';
import { shipOf } from '@/lib/ship';
import { toast, toastError } from '@/lib/toast';
import { Rocket } from './Rocket';
import { useStellar } from './StellarProvider';
import { TierBadge } from './TierBadge';

/** Écran de jeu : choix de la manche, questions chronométrées par le serveur, bilan. */
export function PlayScreen() {
  const { me, setMe } = useStellar();
  const [day, setDay] = useState<DayView | null>(null);
  const [play, setPlay] = useState<PlayView | null>(null);
  const [busy, setBusy] = useState(false);

  const loadDay = useCallback(() => {
    fetchDay().then(setDay).catch(toastError);
  }, []);
  useEffect(loadDay, [loadDay, me?.user?.id]);

  const begin = (round: number) => {
    setBusy(true);
    startRound(round)
      .then(setPlay)
      .catch((err: unknown) => {
        toastError(err);
        loadDay();
      })
      .finally(() => setBusy(false));
  };

  if (!me || !day) return <div className="card h-64 animate-pulse" aria-busy="true" />;

  if (play) {
    return (
      <RoundScreen
        play={play}
        setPlay={setPlay}
        onExit={() => {
          setPlay(null);
          loadDay();
        }}
      />
    );
  }

  if (!me.user) {
    return (
      <section className="card flex flex-col gap-4 p-5" aria-labelledby="board">
        <h2 id="board" className="text-2xl">
          Embarque pour jouer
        </h2>
        <p>Pas besoin de compte : ta partie reste sur cet appareil.</p>
        <button
          className="btn btn-banana"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            enterOnDevice()
              .then(setMe)
              .catch(toastError)
              .finally(() => setBusy(false));
          }}
        >
          Embarquer sans compte
        </button>
        {me.glsc && (
          <a className="btn" href={me.glsc.profileUrl}>
            Me connecter avec mon profil glsc.fr
          </a>
        )}
      </section>
    );
  }

  if (!day.ready) {
    return (
      <section className="card flex flex-col gap-3 p-5" role="status">
        <h2 className="text-2xl">Pas de décollage aujourd’hui</h2>
        <p>
          Les questions du jour ne sont pas encore prêtes. Reviens un peu plus tard : la partie est
          la même pour tout le monde dès qu’elle est en ligne.
        </p>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="rounds">
      <h2 id="rounds" className="text-3xl">
        Partie du {formatDay(day.day)}
      </h2>
      <p>Trois manches de sept questions. Seule ta meilleure manche compte.</p>
      <ol className="grid gap-4 sm:grid-cols-3">
        {day.rounds.map((r) => (
          <li key={r.round} className="card flex flex-col gap-3 p-4">
            <h3 className="text-xl">Manche {r.round}</h3>
            {r.status === 'finished' && (
              <p className="flex items-center gap-2 font-bold">
                <Check className="h-5 w-5" strokeWidth={3} aria-hidden /> Terminée
              </p>
            )}
            {r.score !== null && r.status === 'finished' && (
              <p>
                <span className="font-display text-xl font-bold">
                  {formatKm(scoreToKm(r.score))}
                </span>
                <span className="block text-sm">
                  {zoneOf(r.score)?.label ?? 'Toujours sur le pas de tir'} · {r.score} points
                </span>
              </p>
            )}
            {r.status === 'locked' && (
              <p className="flex items-center gap-2">
                <Lock className="h-5 w-5" strokeWidth={3} aria-hidden /> Termine la manche{' '}
                {r.round - 1} pour l’ouvrir
              </p>
            )}
            {(r.status === 'open' || r.status === 'playing') && (
              <button className="btn btn-banana" disabled={busy} onClick={() => begin(r.round)}>
                {r.status === 'open' ? (
                  <Play className="h-5 w-5" strokeWidth={3} aria-hidden />
                ) : (
                  <RotateCcw className="h-5 w-5" strokeWidth={3} aria-hidden />
                )}
                {r.status === 'open' ? 'Décoller' : 'Reprendre'}
                <span className="sr-only"> la manche {r.round}</span>
              </button>
            )}
          </li>
        ))}
      </ol>
      <p className="text-sm">
        Prochaine partie : {formatDateTime(day.nextDayAt)} (minuit, heure de Paris).
      </p>
    </section>
  );
}

const formatDay = (day: string) =>
  new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`));

/** Compte à rebours affiché à partir du temps restant donné par le serveur (le serveur seul tranche). */
function useCountdown(remainingMs: number | null, key: string) {
  const [left, setLeft] = useState(remainingMs ?? 0);
  useEffect(() => {
    if (remainingMs === null) return;
    const start = performance.now();
    setLeft(remainingMs);
    const t = setInterval(
      () => setLeft(Math.max(0, remainingMs - (performance.now() - start))),
      100,
    );
    return () => clearInterval(t);
  }, [remainingMs, key]);
  return left;
}

export function RoundScreen({
  play,
  setPlay,
  onExit,
}: {
  play: PlayView;
  setPlay: (p: PlayView) => void;
  onExit: () => void;
}) {
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'bad' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const lastSent = useRef(0);
  const q = play.current;
  // La clé change à chaque nouvel essai refusé : le compte à rebours repart du temps donné par le serveur.
  const [sync, setSync] = useState<{ ms: number; key: string } | null>(() =>
    q ? { ms: q.remainingMs, key: `${play.playId}:${q.position}` } : null,
  );
  useEffect(() => {
    setSync(q ? { ms: q.remainingMs, key: `${play.playId}:${q.position}` } : null);
    setFeedback(null);
    setText('');
    if (q) input.current?.focus();
  }, [play.playId, q?.position]);
  const left = useCountdown(sync?.ms ?? null, sync?.key ?? '');

  // Temps écoulé côté affichage : on redemande l'état au serveur (marge réseau comprise) qui clôt la question.
  useEffect(() => {
    if (!q || left > 0) return;
    const t = setTimeout(() => {
      fetchPlay(play.playId).then(setPlay).catch(toastError);
    }, 800);
    return () => clearTimeout(t);
  }, [left, q, play.playId, setPlay]);

  const act = (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    fn()
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.code === 'too_fast') return;
        toastError(err);
      })
      .finally(() => setBusy(false));
  };

  const submit = () =>
    act(async () => {
      if (!text.trim()) return;
      // Le serveur refuse deux essais à moins de MIN_ATTEMPT_GAP_MS : on attend plutôt que de perdre la réponse.
      const wait = lastSent.current + MIN_ATTEMPT_GAP_MS + 50 - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastSent.current = Date.now();
      const r = await sendAnswer(play.playId, text);
      if (r.result.verdict === 'refused') {
        setFeedback({
          tone: r.result.ambiguous ? 'info' : 'bad',
          text: r.result.ambiguous
            ? 'Plusieurs réponses possibles : précise un peu.'
            : `Pas dans notre liste. Essaie encore (${r.result.attemptsLeft} essai${r.result.attemptsLeft > 1 ? 's' : ''}).`,
        });
        setSync({ ms: r.result.remainingMs, key: `${Date.now()}` });
        setText('');
        input.current?.focus();
      }
      setPlay(r.play);
    });

  const last = play.done[play.done.length - 1];

  // Issue de l'événement : affichée juste à sa sortie, pas sur les pauses suivantes.
  const [eventJust, setEventJust] = useState(false);
  const hadEvent = useRef(!!play.event);
  useEffect(() => {
    if (hadEvent.current && !play.event) setEventJust(true);
    else if (play.current) setEventJust(false);
    hadEvent.current = !!play.event;
  }, [play]);

  if (play.finished) return <Recap play={play} onExit={onExit} setPlay={setPlay} />;

  if (play.event) {
    return (
      <SpaceEvent
        play={play}
        event={play.event}
        busy={busy}
        onAnswer={(choice) => act(async () => setPlay(await answerEvent(play.playId, choice)))}
        onTimeout={() => void fetchPlay(play.playId).then(setPlay).catch(toastError)}
      />
    );
  }

  if (!q && last) {
    return (
      <section className="flex flex-col gap-4" aria-labelledby="outcome">
        <Progress play={play} />
        {eventJust && play.eventResult && (
          <p
            className={`card p-4 font-bold ${play.eventResult === 'won' ? 'bg-mint' : 'bg-peach'}`}
            role="status"
          >
            {play.eventResult === 'won'
              ? 'Événement réussi : ta fusée prend un bon élan !'
              : 'Raté pour cet événement : rien de perdu, on continue.'}
          </p>
        )}
        <Outcome outcome={last} headingId="outcome" playId={play.playId} setPlay={setPlay} />
        <button
          className="btn btn-banana self-start"
          autoFocus
          disabled={busy}
          onClick={() => act(async () => setPlay(await nextQuestion(play.playId)))}
        >
          Question suivante
        </button>
      </section>
    );
  }

  if (!q) return null;
  const pct = Math.round((left / QUESTION_MS) * 100);
  const seconds = Math.ceil(left / 1000);
  return (
    <section className="flex flex-col gap-4" aria-labelledby="prompt">
      <Progress play={play} />
      <div className="card flex flex-col gap-4 p-5">
        <p className="w-fit rounded-full border-3 border-ink bg-lilac px-3 py-0.5 text-sm font-bold">
          {themeLabel(q.theme)}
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
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="w-10 text-right font-display text-xl font-bold tabular-nums" aria-hidden>
            {seconds}
          </span>
        </div>
        <form
          className="flex flex-col gap-3 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label htmlFor="answer" className="sr-only">
            Ta réponse
          </label>
          <input
            id="answer"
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
            onClick={() => act(async () => setPlay(await passQuestion(play.playId)))}
          >
            <SkipForward className="h-5 w-5" strokeWidth={3} aria-hidden /> Passer
          </button>
        </form>
        <p
          aria-live="polite"
          className={`min-h-6 font-bold ${feedback?.tone === 'bad' ? 'text-red-800' : ''}`}
        >
          {feedback?.text}
        </p>
        <p className="text-sm">
          Une réponse fausse ne coûte rien. Plus ta réponse est rare, plus tu iras loin.
        </p>
      </div>
    </section>
  );
}

function Progress({ play }: { play: PlayView }) {
  const n = play.current?.position ?? play.done.length;
  return (
    <p className="flex flex-wrap justify-between gap-2 font-display text-lg font-bold">
      <span>
        Manche {play.round} · Question {n} sur {QUESTIONS_PER_ROUND}
      </span>
      <span aria-label={`Distance parcourue : ${formatKm(scoreToKm(play.score))}`}>
        🚀 {formatKm(scoreToKm(play.score))}
      </span>
    </p>
  );
}

/** Événement spatial : une question rapide (vrai/faux ou QCM), chronométrée par le serveur. */
function SpaceEvent({
  play,
  event,
  busy,
  onAnswer,
  onTimeout,
}: {
  play: PlayView;
  event: EventView;
  busy: boolean;
  onAnswer: (choice: boolean | number) => void;
  onTimeout: () => void;
}) {
  const left = useCountdown(event.remainingMs, `${play.playId}:event`);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    if (left > 0) return;
    const t = setTimeout(onTimeout, 1200);
    return () => clearTimeout(t);
  }, [left, onTimeout]);
  const seconds = Math.ceil(left / 1000);
  const options: { label: string; value: boolean | number }[] = event.choices
    ? event.choices.map((label, i) => ({ label, value: i }))
    : [
        { label: 'Vrai', value: true },
        { label: 'Faux', value: false },
      ];
  return (
    <section className="flex flex-col gap-4" aria-labelledby="event">
      <Progress play={play} />
      <div className="card flex flex-col gap-4 bg-nebula p-5">
        <p className="flex items-center gap-2 font-display text-lg font-bold">
          <Zap className="h-6 w-6" strokeWidth={3} aria-hidden /> Événement : {event.name} !
        </p>
        <h2 id="event" className="text-2xl sm:text-3xl">
          {event.prompt}
        </h2>
        <p className="font-bold" aria-live="polite">
          {seconds > 0 ? `${seconds} s pour répondre` : 'Temps écoulé'}
          <span className="sr-only"> (sur {EVENT_MS / 1000})</span>
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {options.map((o, i) => (
            <button
              key={o.label}
              ref={i === 0 ? first : undefined}
              className="btn btn-banana"
              disabled={busy || left <= 0}
              onClick={() => onAnswer(o.value)}
            >
              {o.label}
            </button>
          ))}
        </div>
        <p className="text-sm">Bonne réponse : un bonus de distance. Mauvaise : rien de perdu.</p>
      </div>
    </section>
  );
}

/** « Je conteste » : envoie la réponse refusée à la modération ; affiche ensuite l'état de la contestation. */
function Contest({
  outcome,
  playId,
  setPlay,
  compact = false,
}: {
  outcome: QuestionOutcome;
  playId: string;
  setPlay: (p: PlayView) => void;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  if (outcome.contest === 'none') return null;
  if (outcome.contest !== 'available') {
    const text = {
      open: 'Contestation envoyée : un administrateur va la relire.',
      accepted: 'Contestation acceptée : ta réponse compte.',
      rejected: 'Contestation relue : la réponse n’est pas retenue.',
    }[outcome.contest];
    return <p className="text-sm font-bold">{text}</p>;
  }
  return (
    <div
      className={compact ? '' : 'flex flex-col gap-2 rounded-xl border-3 border-ink bg-white p-3'}
    >
      {!compact && (
        <p className="text-sm">
          Ta réponse « {outcome.refused} » n’a pas été reconnue. Si elle est juste, conteste : elle
          sera relue et, si elle est acceptée, comptera pour toi et pour tout le monde.
        </p>
      )}
      <button
        className="btn btn-coral self-start !min-h-9 !py-1 text-sm"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          contestAnswer(playId, outcome.position)
            .then(setPlay)
            .catch(toastError)
            .finally(() => setBusy(false));
        }}
      >
        <Flag className="h-4 w-4" strokeWidth={3} aria-hidden /> Je conteste
        <span className="sr-only"> la question {outcome.position}</span>
      </button>
    </div>
  );
}

function Outcome({
  outcome,
  headingId,
  playId,
  setPlay,
}: {
  outcome: QuestionOutcome;
  headingId?: string;
  playId: string;
  setPlay: (p: PlayView) => void;
}) {
  return (
    <div className="card flex flex-col gap-3 p-5" role="status">
      <p className="text-sm font-bold">{outcome.prompt}</p>
      <h2 id={headingId} className="flex items-center gap-2 text-2xl">
        {outcome.label ? (
          <>
            <Check className="h-6 w-6" strokeWidth={3} aria-hidden /> {outcome.label}
            {outcome.tier && <TierBadge tier={outcome.tier} />}
            {outcome.lastSecond && (
              <span className="rounded-full border-3 border-ink bg-banana px-2 text-sm">
                Dernière seconde !
              </span>
            )}
          </>
        ) : (
          <>
            <X className="h-6 w-6" strokeWidth={3} aria-hidden /> Pas de réponse
          </>
        )}
      </h2>
      {outcome.label && (
        <p className="text-sm">
          +{outcome.points} points (estimation : la rareté s’affine au fil des joueurs du jour)
        </p>
      )}
      <p>
        <span className="font-bold">Le savais-tu ? </span>
        {outcome.anecdote}
      </p>
      <p className="text-sm">
        Source :{' '}
        <a
          className="underline"
          href={outcome.source.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {outcome.source.title}
        </a>
      </p>
      <Contest outcome={outcome} playId={playId} setPlay={setPlay} />
    </div>
  );
}

function Recap({
  play,
  onExit,
  setPlay,
}: {
  play: PlayView;
  onExit: () => void;
  setPlay: (p: PlayView) => void;
}) {
  const found = play.done.filter((d) => d.label).length;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const last = play.done[play.done.length - 1];
  const { me, refresh } = useStellar();
  const [news, setNews] = useState<ProgressView['news']>([]);
  useEffect(() => {
    // Crédits, quêtes et succès gagnés pendant la manche (jamais hors classement).
    if (!play.ranked) return;
    fetchProgress()
      .then((p) => {
        setNews(p.news);
        void refresh();
      })
      .catch(() => undefined);
  }, [refresh, play.ranked]);
  const share = () => {
    const text = shareText(
      play.day,
      play.round,
      play.score,
      play.done.map((d) => d.tier),
      SITE_URL,
    );
    const done = () => toast('Résultat copié : colle-le où tu veux');
    if (typeof navigator.share === 'function') {
      navigator.share({ text }).catch(() => undefined);
    } else {
      navigator.clipboard.writeText(text).then(done).catch(toastError);
    }
  };
  return (
    <section className="flex flex-col gap-4" aria-labelledby="recap">
      {last && <Outcome outcome={last} playId={play.playId} setPlay={setPlay} />}
      <div className="card flex flex-col gap-3 p-5">
        <div className="flex items-center gap-3">
          <Rocket className="h-12 w-12" skin={shipOf(me).skin} />
          <h2 id="recap" ref={heading} tabIndex={-1} className="text-2xl">
            Manche {play.round} terminée : {found} réponse{found > 1 ? 's' : ''} sur{' '}
            {QUESTIONS_PER_ROUND}
          </h2>
        </div>
        <ol className="flex flex-col gap-1">
          {play.done.map((d) => (
            <li key={d.position} className="flex flex-wrap items-center gap-2">
              <span className="font-bold tabular-nums">{d.position}.</span>
              <span className="min-w-0 flex-1">{d.prompt}</span>
              <span className="font-bold">{d.label ?? (d.refused ? `« ${d.refused} »` : '—')}</span>
              {d.tier && <TierBadge tier={d.tier} small />}
              {d.position !== last?.position && (
                <Contest outcome={d} playId={play.playId} setPlay={setPlay} compact />
              )}
            </li>
          ))}
        </ol>
        <div className="rounded-xl border-3 border-ink bg-night p-4 text-cream">
          <p className="font-display text-3xl font-bold">{formatKm(scoreToKm(play.score))}</p>
          <p>
            {zoneOf(play.score)
              ? `Zone atteinte : ${zoneOf(play.score)!.label}`
              : 'Ta fusée n’a pas encore quitté l’atmosphère'}{' '}
            · {play.score} points
            {play.eventResult === 'won' && ' · événement réussi'}
          </p>
          <p className="text-sm">
            {!play.ranked
              ? 'Hors classement : partie des archives, sans effet sur ta journée ni tes crédits.'
              : play.final
                ? 'Score définitif, recalculé avec toutes les réponses de la journée.'
                : 'Estimation : la rareté de tes réponses est recalculée cette nuit avec celles de tous les joueurs du jour.'}
          </p>
        </div>
        {news.length > 0 && (
          <ul
            className="flex flex-col gap-1 rounded-xl border-3 border-ink bg-mint p-3"
            aria-label="Gains"
          >
            {news.map((n) => (
              <li key={`${n.kind}-${n.label}`} className="font-bold">
                {n.kind === 'card'
                  ? `Nouvelle fiche de collection : ${n.label}`
                  : `${n.kind === 'quest' ? 'Quête accomplie' : 'Succès'} : ${n.label} (+${n.credits} crédits)`}
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-3">
          <button className="btn btn-banana" onClick={onExit}>
            {play.ranked ? 'Retour aux manches' : 'Retour aux archives'}
          </button>
          {play.ranked && (
            <>
              <button className="btn btn-sky" onClick={share}>
                <Share2 className="h-5 w-5" strokeWidth={3} aria-hidden /> Partager
              </button>
              <Link className="btn" href="/hangar">
                Hangar
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
