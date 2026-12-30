'use client';

import type { ArchiveDay, ArchiveView, PlayView } from '@stellar/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ApiError, enterOnDevice, fetchArchive, fetchArchives, playArchive } from '@/lib/api';
import { themeLabel } from '@/lib/themes';
import { toastError } from '@/lib/toast';
import { Source } from './Instruments';
import { RoundScreen } from './PlayScreen';
import { useStellar } from './StellarProvider';
import { Deck, Warming } from './Windshield';

export const formatArchiveDay = (day: string): string =>
  new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T12:00:00Z`));

/** Liste des parties passées, de la plus récente à la plus ancienne. */
export function ArchiveList() {
  const [days, setDays] = useState<ArchiveDay[] | null>(null);
  const [more, setMore] = useState(true);
  useEffect(() => {
    fetchArchives()
      .then((d) => {
        setDays(d);
        setMore(d.length >= 60);
      })
      .catch(toastError);
  }, []);
  if (!days) return <p aria-busy="true">Ouverture des archives…</p>;
  return (
    <>
      <Link className="btn btn-go" href="/sans-fin">
        Mode sans fin
      </Link>
      {days.length === 0 ? (
        <p>Pas encore d’archives : la première partie y entrera après minuit.</p>
      ) : (
        <ul className="sheet days">
          {days.map((d) => (
            <li key={d.day}>
              <Link href={`/archives/${d.day}`}>
                <strong>{formatArchiveDay(d.day)}</strong>
                <span className="muted">
                  {d.players} pilote{d.players > 1 ? 's' : ''} classé{d.players > 1 ? 's' : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {more && days.length > 0 && (
        <button
          className="btn"
          onClick={() => {
            fetchArchives(days[days.length - 1]!.day)
              .then((d) => {
                setDays([...days, ...d]);
                setMore(d.length >= 60);
              })
              .catch(toastError);
          }}
        >
          Jours plus anciens
        </button>
      )}
    </>
  );
}

/** Une partie passée : questions, anecdotes, réponses les plus données, et chaque manche à rejouer. */
export function ArchiveDayScreen({ day }: { day: string }) {
  const { me, setMe } = useStellar();
  const [view, setView] = useState<ArchiveView | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [play, setPlay] = useState<PlayView | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchArchive(day)
      .then(setView)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 404) setMissing(err.message);
        else toastError(err);
      });
  }, [day]);

  const replay = (round: number) => {
    if (busy) return;
    setBusy(true);
    (me?.user ? Promise.resolve() : enterOnDevice().then(setMe))
      .then(() => playArchive(day, round))
      .then(setPlay)
      .catch(toastError)
      .finally(() => setBusy(false));
  };

  if (play) {
    return (
      <RoundScreen
        play={play}
        setPlay={setPlay}
        onExit={() => {
          setPlay(null);
          window.scrollTo(0, 0);
        }}
      />
    );
  }

  if (!view && !missing) return <Warming />;
  return (
    <Deck
      title={/^\d{4}-\d{2}-\d{2}$/.test(day) ? formatArchiveDay(day) : 'Archives'}
      intro={
        view &&
        `${view.players} pilote${view.players > 1 ? 's' : ''} classé${view.players > 1 ? 's' : ''} ce jour-là.`
      }
      zone="jupiter"
    >
      <p>
        <Link href="/archives">Toutes les archives</Link>
      </p>
      {missing && <p>{missing.charAt(0).toUpperCase() + missing.slice(1)}.</p>}
      {view && (
        <p>
          Chaque manche se rejoue hors classement, sans effet sur ta journée ni tes crédits. Les
          réponses rares ne sont jamais dévoilées.
        </p>
      )}
      {view?.rounds.map((r) => (
        <section key={r.round} className="stack" aria-labelledby={`r${r.round}`}>
          <div className="row">
            <h2 id={`r${r.round}`} className="grow">
              Manche {r.round}
            </h2>
            <button className="btn btn-go" disabled={busy} onClick={() => replay(r.round)}>
              Rejouer
              <span className="sr-only"> la manche {r.round}</span>
            </button>
          </div>
          <ol className="sheet past">
            {r.questions.map((q) => (
              <li key={q.position}>
                <p className="muted">{themeLabel(q.theme)}</p>
                <h3>{q.prompt}</h3>
                {q.top.length > 0 && (
                  <p>
                    <strong>Les plus données : </strong>
                    {q.top.map((a) => a.label).join(', ')}
                  </p>
                )}
                <p>{q.anecdote}</p>
                <Source source={q.source} />
              </li>
            ))}
          </ol>
        </section>
      ))}
    </Deck>
  );
}
