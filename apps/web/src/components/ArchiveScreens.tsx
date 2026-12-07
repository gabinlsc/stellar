'use client';

import type { ArchiveDay, ArchiveView, PlayView } from '@stellar/shared';
import { ArrowLeft, Infinity as InfinityIcon, Play } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ApiError, enterOnDevice, fetchArchive, fetchArchives, playArchive } from '@/lib/api';
import { themeLabel } from '@/lib/themes';
import { toastError } from '@/lib/toast';
import { RoundScreen } from './PlayScreen';
import { useStellar } from './StellarProvider';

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
  if (!days) return <div className="card h-48 animate-pulse" aria-busy="true" />;
  return (
    <>
      <Link className="btn btn-sky self-start" href="/sans-fin">
        <InfinityIcon className="h-5 w-5" strokeWidth={3} aria-hidden /> Mode sans fin
      </Link>
      {days.length === 0 ? (
        <p className="card p-5">
          Pas encore d’archives : la première partie y entrera après minuit.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {days.map((d) => (
            <li key={d.day}>
              <Link
                className="card flex flex-col gap-1 p-4 hover:bg-banana"
                href={`/archives/${d.day}`}
              >
                <span className="font-display text-lg font-bold capitalize">
                  {formatArchiveDay(d.day)}
                </span>
                <span className="text-sm">
                  {d.players} pilote{d.players > 1 ? 's' : ''} classé{d.players > 1 ? 's' : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {more && days.length > 0 && (
        <button
          className="btn self-start"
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

  return (
    <>
      <Link className="flex items-center gap-2 font-bold underline" href="/archives">
        <ArrowLeft className="h-4 w-4" strokeWidth={3} aria-hidden /> Toutes les archives
      </Link>
      <h1 className="text-3xl capitalize sm:text-4xl">
        {/^\d{4}-\d{2}-\d{2}$/.test(day) ? formatArchiveDay(day) : 'Archives'}
      </h1>
      {missing ? (
        <p className="card p-5">{missing.charAt(0).toUpperCase() + missing.slice(1)}.</p>
      ) : !view ? (
        <div className="card h-64 animate-pulse" aria-busy="true" />
      ) : (
        <>
          <p>
            {view.players} pilote{view.players > 1 ? 's' : ''} classé{view.players > 1 ? 's' : ''}{' '}
            ce jour-là. Pour chaque question : les réponses les plus données, jamais les rares.
          </p>
          {view.rounds.map((r) => (
            <section key={r.round} className="flex flex-col gap-3" aria-labelledby={`r${r.round}`}>
              <div className="flex flex-wrap items-center gap-3">
                <h2 id={`r${r.round}`} className="flex-1 text-2xl">
                  Manche {r.round}
                </h2>
                <button className="btn btn-banana" disabled={busy} onClick={() => replay(r.round)}>
                  <Play className="h-5 w-5" strokeWidth={3} aria-hidden /> Rejouer
                  <span className="sr-only"> la manche {r.round}</span>
                </button>
              </div>
              <p className="text-sm">Hors classement : sans effet sur ta journée ni tes crédits.</p>
              <ol className="flex flex-col gap-3">
                {r.questions.map((q) => (
                  <li key={q.position} className="card flex flex-col gap-2 p-4">
                    <p className="w-fit rounded-full border-3 border-ink bg-lilac px-3 py-0.5 text-sm font-bold">
                      {themeLabel(q.theme)}
                    </p>
                    <h3 className="text-lg">
                      {q.position}. {q.prompt}
                    </h3>
                    {q.top.length > 0 && (
                      <p>
                        <span className="font-bold">Les plus données : </span>
                        {q.top.map((a) => a.label).join(', ')}
                      </p>
                    )}
                    <p className="text-sm">{q.anecdote}</p>
                    <a
                      className="text-xs underline"
                      href={q.source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Source : {q.source.title}
                    </a>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </>
      )}
    </>
  );
}
