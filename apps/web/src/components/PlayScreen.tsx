'use client';

import type { DayView, EventView, PlayView, ProgressView, QuestionOutcome } from '@stellar/shared';
import {
  EVENT_MS,
  QUESTIONS_PER_ROUND,
  ZONES,
  formatKm,
  scoreToKm,
  shareText,
  zoneOf,
} from '@stellar/shared';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
import { useCountdown } from '@/lib/countdown';
import { useLeaveButton } from '@/lib/leave';
import { SITE_URL } from '@/lib/legal';
import { shipOf } from '@/lib/ship';
import { toast, toastError } from '@/lib/toast';
import { Porthole, Rarity, Route, Source } from './Instruments';
import { QuestionConsole } from './QuestionConsole';
import { useStellar } from './StellarProvider';
import { Deck, Warming, Windshield } from './Windshield';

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

  if (!me || !day) return <Warming />;

  if (play) {
    return (
      <RoundScreen
        play={play}
        setPlay={setPlay}
        onExit={() => {
          setPlay(null);
          loadDay();
          window.scrollTo(0, 0);
        }}
      />
    );
  }

  if (!me.user) {
    return (
      <Deck
        title="Embarque pour jouer"
        intro="Pas besoin de compte : ta partie reste sur cet appareil."
        zone={null}
      >
        <div className="start">
          <button
            className="btn btn-go btn-big"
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
        </div>
      </Deck>
    );
  }

  if (!day.ready) {
    return (
      <Deck title="Pas de décollage aujourd’hui" zone={null}>
        <p role="status">
          Les questions du jour ne sont pas encore prêtes. Reviens un peu plus tard : la partie est
          la même pour tout le monde dès qu’elle est en ligne.
        </p>
      </Deck>
    );
  }

  const best = Math.max(0, ...day.rounds.map((r) => (r.status === 'finished' && r.score) || 0));
  return (
    <Deck
      title={`Partie du ${formatDay(day.day)}`}
      intro="Trois manches de sept questions. Seule ta meilleure manche compte."
      zone={zoneOf(best)?.id ?? null}
      ship={shipOf(me).skin}
    >
      <ol className="rounds">
        {day.rounds.map((r) => {
          const finished = r.status === 'finished';
          const score = finished ? (r.score ?? 0) : 0;
          const zone = zoneOf(score);
          return (
            <li key={r.round}>
              <Porthole zone={zone?.id ?? 'sol'} closed={r.status === 'locked'} />
              <div>
                <h2>Manche {r.round}</h2>
                {finished && (
                  <>
                    <p className="muted">Terminée</p>
                    <p>
                      <strong>{formatKm(scoreToKm(score))}</strong>
                    </p>
                    <p className="muted">
                      {zone?.label ?? 'Toujours sur le pas de tir'}, {score} points
                    </p>
                  </>
                )}
                {r.status === 'locked' && (
                  <p className="muted">Termine la manche {r.round - 1} pour l’ouvrir.</p>
                )}
                {(r.status === 'open' || r.status === 'playing') && (
                  <button className="btn btn-go" disabled={busy} onClick={() => begin(r.round)}>
                    {r.status === 'open' ? 'Décoller' : 'Reprendre'}
                    <span className="sr-only"> la manche {r.round}</span>
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="muted">La prochaine partie arrive à minuit, heure de Paris.</p>
    </Deck>
  );
}

const formatDay = (day: string) =>
  new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`));

export function RoundScreen({
  play,
  setPlay,
  onExit,
}: {
  play: PlayView;
  setPlay: (p: PlayView) => void;
  onExit: () => void;
}) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useLeaveButton(onExit);
  const q = play.current;
  // La clé change à chaque nouvel essai refusé : le compte à rebours repart du temps donné par le serveur.
  const [sync, setSync] = useState<{ ms: number; key: string } | null>(() =>
    q ? { ms: q.remainingMs, key: `${play.playId}:${q.position}` } : null,
  );
  useEffect(() => {
    setSync(q ? { ms: q.remainingMs, key: `${play.playId}:${q.position}` } : null);
    setFeedback(null);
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

  const answer = async (text: string): Promise<boolean> => {
    const r = await sendAnswer(play.playId, text);
    const refused = r.result.verdict === 'refused';
    if (r.result.verdict === 'refused') {
      setFeedback(
        r.result.ambiguous
          ? 'Plusieurs réponses possibles : précise un peu.'
          : `Pas dans notre liste. Essaie encore (${r.result.attemptsLeft} essai${r.result.attemptsLeft > 1 ? 's' : ''}).`,
      );
      setSync({ ms: r.result.remainingMs, key: `${Date.now()}` });
    }
    setPlay(r.play);
    return refused;
  };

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
      <section aria-labelledby="outcome">
        <Flight play={play} />
        <div className="inner console">
          {eventJust && play.eventResult && (
            <p className="event-result" role="status">
              {play.eventResult === 'won'
                ? 'Événement réussi : ta fusée prend un bon élan !'
                : 'Raté pour cet événement : rien de perdu, on continue.'}
            </p>
          )}
          <Outcome outcome={last} headingId="outcome" playId={play.playId} setPlay={setPlay}>
            <button
              className="btn btn-go"
              autoFocus
              disabled={busy}
              onClick={() => act(async () => setPlay(await nextQuestion(play.playId)))}
            >
              Question suivante
            </button>
          </Outcome>
        </div>
      </section>
    );
  }

  if (!q) return null;
  return (
    <section aria-labelledby="prompt" data-playing>
      <Flight play={play} />
      <div className="inner console">
        <QuestionConsole
          id="answer"
          headingId="prompt"
          questionKey={`${play.playId}:${q.position}`}
          theme={q.theme}
          prompt={q.prompt}
          left={left}
          busy={busy}
          feedback={feedback}
          run={act}
          onAnswer={answer}
          onPass={async () => setPlay(await passQuestion(play.playId))}
        />
      </div>
    </section>
  );
}

/** Le vol en cours : ce qu'on voit dehors, la distance parcourue et la route qui reste. */
function Flight({ play }: { play: PlayView }) {
  const { me } = useStellar();
  const n = play.current?.position ?? play.done.length;
  const next = ZONES.find((z) => z.score > play.score);
  return (
    <>
      <Windshield zone={zoneOf(play.score)?.id ?? null} size="play" ship={shipOf(me).skin}>
        <p>
          Manche {play.round}, question {n} sur {QUESTIONS_PER_ROUND}
        </p>
        <p className="distance">
          <span className="sr-only">Distance parcourue : </span>
          {formatKm(scoreToKm(play.score))}
        </p>
        {next && <p>Prochaine étape : {next.label}</p>}
      </Windshield>
      <div className="inner">
        <Route score={play.score} skin={shipOf(me).skin} />
      </div>
    </>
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
    <section aria-labelledby="event" data-playing>
      <Flight play={play} />
      <div className="alarm">
        <div className="inner console">
          <p className="alarm-name">Événement : {event.name} !</p>
          <h2 id="event">{event.prompt}</h2>
          <p aria-live="polite">
            <strong>
              {seconds > 0 ? `${seconds} s pour répondre` : 'Temps écoulé'}
              <span className="sr-only"> (sur {EVENT_MS / 1000})</span>
            </strong>
          </p>
          <div className="choices">
            {options.map((o, i) => (
              <button
                key={o.label}
                ref={i === 0 ? first : undefined}
                className="btn btn-big"
                disabled={busy || left <= 0}
                onClick={() => onAnswer(o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <p>Bonne réponse : un bonus de distance. Mauvaise : rien de perdu.</p>
        </div>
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
    return (
      <p className="contest">
        <strong>{text}</strong>
      </p>
    );
  }
  return (
    <div className="contest">
      {!compact && (
        <p>
          Ta réponse « {outcome.refused} » n’a pas été reconnue. Si elle est juste, conteste : elle
          sera relue et, si elle est acceptée, comptera pour toi et pour tout le monde.
        </p>
      )}
      <button
        className="btn"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          contestAnswer(playId, outcome.position)
            .then(setPlay)
            .catch(toastError)
            .finally(() => setBusy(false));
        }}
      >
        Je conteste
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
  children,
}: {
  outcome: QuestionOutcome;
  headingId?: string;
  playId: string;
  setPlay: (p: PlayView) => void;
  children?: ReactNode;
}) {
  return (
    <div className="outcome">
      <div role="status">
        <p className="muted">{outcome.prompt}</p>
        <h2 id={headingId}>
          {outcome.label ?? 'Pas de réponse'}
          {outcome.tier && <Rarity tier={outcome.tier} />}
        </h2>
        {outcome.label && (
          <p>
            <strong>+{outcome.points} points</strong>
            {outcome.lastSecond && ', bonus dernière seconde compris'}
          </p>
        )}
      </div>
      {children}
      <div className="sheet">
        <p>
          <strong>Le savais-tu ? </strong>
          {outcome.anecdote}
        </p>
        <Source source={outcome.source} />
        <Contest outcome={outcome} playId={playId} setPlay={setPlay} />
      </div>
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
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, []);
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
  const zone = zoneOf(play.score);
  const cards = news.filter((n) => n.kind === 'card').map((n) => n.label);
  return (
    <section aria-labelledby="recap">
      <Windshield zone={zone?.id ?? null} ship={shipOf(me).skin}>
        <h2 id="recap" ref={heading} tabIndex={-1} className="recap-title">
          Manche {play.round} terminée{'\u00a0'}: {found} réponse{found > 1 ? 's' : ''} sur{' '}
          {QUESTIONS_PER_ROUND}
        </h2>
        <p className="distance distance-final">{formatKm(scoreToKm(play.score))}</p>
        <p>
          {zone ? `Zone atteinte : ${zone.label}` : 'Ta fusée n’a pas encore quitté l’atmosphère'},{' '}
          {play.score} points
          {play.eventResult === 'won' && ', événement réussi'}
        </p>
      </Windshield>
      <div className="inner">
        <Route score={play.score} skin={shipOf(me).skin} />
      </div>
      <div className="inner console">
        <div className="row">
          <button className="btn btn-go" onClick={onExit}>
            {play.ranked ? 'Retour aux manches' : 'Retour aux archives'}
          </button>
          {play.ranked && (
            <>
              <button className="btn" onClick={share}>
                Partager
              </button>
              <Link className="btn" href="/hangar">
                Hangar
              </Link>
            </>
          )}
        </div>
        {news.length > 0 && (
          <ul className="gains" aria-label="Gains">
            {news
              .filter((n) => n.kind !== 'card')
              .map((n) => (
                <li key={`${n.kind}-${n.label}`}>
                  {n.kind === 'quest' ? 'Quête accomplie' : 'Succès'} : {n.label} (+{n.credits}{' '}
                  crédits)
                </li>
              ))}
            {cards.length > 0 && (
              <li>
                {cards.length > 1
                  ? 'Nouvelles fiches de collection'
                  : 'Nouvelle fiche de collection'}{' '}
                : {cards.join(', ')}
              </li>
            )}
          </ul>
        )}
        <p className="muted">
          {!play.ranked
            ? 'Hors classement : partie des archives, sans effet sur ta journée ni tes crédits.'
            : play.final
              ? 'Score définitif, recalculé avec toutes les réponses de la journée.'
              : 'Estimation : la rareté de tes réponses est recalculée cette nuit avec celles de tous les joueurs du jour.'}
        </p>
        {last && <Outcome outcome={last} playId={play.playId} setPlay={setPlay} />}
        <ol className="log">
          {play.done.map((d) => (
            <li key={d.position}>
              <span className="log-prompt">{d.prompt}</span>
              <strong>{d.label ?? (d.refused ? `« ${d.refused} »` : 'Pas de réponse')}</strong>
              {d.tier && <Rarity tier={d.tier} />}
              {d.position !== last?.position && (
                <Contest outcome={d} playId={play.playId} setPlay={setPlay} compact />
              )}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
