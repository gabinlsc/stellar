'use client';

import type { LeaderboardView, LeagueView, Period, SeasonView } from '@stellar/shared';
import { PERIODS, formatKm, scoreToKm } from '@stellar/shared';
import { Copy, LogOut, Plus, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  createLeague,
  fetchLeaderboard,
  fetchLeagues,
  fetchSeasons,
  joinLeague,
  leaveLeague,
} from '@/lib/api';
import { toast, toastError } from '@/lib/toast';
import { useStellar } from './StellarProvider';

const PERIOD_LABEL: Record<Period, string> = { day: 'Jour', week: 'Semaine', month: 'Mois' };

function dateFr(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

function monthFr(month: string): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString('fr-FR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Classements jour, semaine, mois (général ou par ligue), saisons passées et ligues privées. */
export function LeaderboardScreen() {
  const { me } = useStellar();
  const [period, setPeriod] = useState<Period>('day');
  const [league, setLeague] = useState('');
  const [board, setBoard] = useState<LeaderboardView | null>(null);
  const [seasons, setSeasons] = useState<SeasonView[]>([]);
  const [leagues, setLeagues] = useState<LeagueView[]>([]);
  const isProfile = me?.user?.kind === 'profile';

  useEffect(() => {
    let live = true;
    setBoard(null);
    fetchLeaderboard(period, league || undefined)
      .then((b) => live && setBoard(b))
      .catch(toastError);
    return () => {
      live = false;
    };
  }, [period, league]);

  useEffect(() => {
    fetchSeasons().then(setSeasons).catch(toastError);
  }, []);

  const loadLeagues = useCallback(() => {
    if (!isProfile) return;
    fetchLeagues().then(setLeagues).catch(toastError);
  }, [isProfile]);
  useEffect(loadLeagues, [loadLeagues]);

  return (
    <div className="flex flex-col gap-6">
      <section className="card flex flex-col gap-4 p-5" aria-labelledby="board">
        <h2 id="board" className="sr-only">
          Tableau
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Période" className="flex gap-2">
            {PERIODS.map((p) => (
              <button
                key={p}
                className={`btn !min-h-10 !py-1 ${period === p ? 'btn-banana' : ''}`}
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
              >
                {PERIOD_LABEL[p]}
              </button>
            ))}
          </div>
          {leagues.length > 0 && (
            <label className="flex items-center gap-2 font-bold">
              Ligue
              <select className="field" value={league} onChange={(e) => setLeague(e.target.value)}>
                <option value="">Tout le monde</option>
                {leagues.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {!board ? (
          <div className="h-48 animate-pulse rounded-xl bg-white" aria-busy="true" />
        ) : (
          <>
            <p className="text-sm">
              {board.from === board.to
                ? `Le ${dateFr(board.from)}`
                : `Du ${dateFr(board.from)} au ${dateFr(board.to)}`}
              {' · '}
              {board.players} joueur{board.players > 1 ? 's' : ''}
              {board.league ? ` · ligue ${board.league.name}` : ''}
              {board.final
                ? ''
                : ' · Estimation : les scores sont recalculés chaque nuit selon les réponses de tout le monde.'}
            </p>
            {board.top.length === 0 ? (
              <p>Personne n’est encore classé sur cette période.</p>
            ) : (
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b-3 border-ink">
                    <th scope="col" className="py-2 pr-2">
                      Rang
                    </th>
                    <th scope="col" className="py-2 pr-2">
                      Pilote
                    </th>
                    <th scope="col" className="py-2 pr-2 text-right">
                      Score
                    </th>
                    <th scope="col" className="hidden py-2 text-right sm:table-cell">
                      Distance
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {board.top.map((r) => (
                    <Row key={`${r.rank}-${r.name}`} row={r} period={period} />
                  ))}
                  {board.me && !board.top.some((r) => r.me) && (
                    <>
                      <tr aria-hidden>
                        <td colSpan={4} className="py-1 text-center">
                          …
                        </td>
                      </tr>
                      <Row row={board.me} period={period} />
                    </>
                  )}
                </tbody>
              </table>
            )}
          </>
        )}
        {me?.user && !isProfile && (
          <p className="rounded-xl border-3 border-ink bg-peach p-3 text-sm">
            Seuls les profils glsc.fr apparaissent au classement. Connecte ton profil depuis la page
            Profil pour y figurer et rejoindre des ligues.
          </p>
        )}
      </section>

      {isProfile && <Leagues leagues={leagues} reload={loadLeagues} onPick={setLeague} />}

      <section className="card flex flex-col gap-3 p-5" aria-labelledby="seasons">
        <h2 id="seasons" className="text-2xl">
          Saisons passées
        </h2>
        <p className="text-sm">
          Une saison dure un mois : le meilleur cumul l’emporte, pour la gloire.
        </p>
        {seasons.length === 0 ? (
          <p>La première saison est en cours.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {seasons.map((s) => (
              <li key={s.month} className="rounded-xl border-3 border-ink bg-white p-3">
                <h3 className="text-lg capitalize">{monthFr(s.month)}</h3>
                <ol>
                  {s.podium.map((p) => (
                    <li key={p.rank}>
                      {['🥇', '🥈', '🥉'][p.rank - 1] ?? `${p.rank}.`} {p.name} · {p.score}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Row({ row, period }: { row: LeaderboardView['top'][number]; period: Period }) {
  return (
    <tr className={`border-b border-ink/20 ${row.me ? 'bg-banana font-bold' : ''}`}>
      <td className="py-2 pr-2 tabular-nums">{row.rank}</td>
      <td className="py-2 pr-2">
        {row.name}
        {row.me && <span className="sr-only"> (toi)</span>}
        {period !== 'day' && (
          <span className="block text-xs font-normal">
            {row.days} jour{row.days > 1 ? 's' : ''}
          </span>
        )}
      </td>
      <td className="py-2 pr-2 text-right tabular-nums">{row.score}</td>
      <td className="hidden py-2 text-right sm:table-cell">
        {period === 'day' ? formatKm(scoreToKm(row.score)) : '–'}
      </td>
    </tr>
  );
}

function Leagues({
  leagues,
  reload,
  onPick,
}: {
  leagues: LeagueView[];
  reload: () => void;
  onPick: (code: string) => void;
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const run = (fn: () => Promise<void>) => (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    fn()
      .then(reload)
      .catch(toastError)
      .finally(() => setBusy(false));
  };

  return (
    <section className="card flex flex-col gap-4 p-5" aria-labelledby="leagues">
      <h2 id="leagues" className="text-2xl">
        Mes ligues
      </h2>
      <p className="text-sm">
        Une ligue privée, c’est un classement entre amis. Partage son code à 6 caractères pour les
        inviter.
      </p>
      {leagues.length > 0 && (
        <ul className="flex flex-col gap-2">
          {leagues.map((l) => (
            <li
              key={l.code}
              className="flex flex-wrap items-center gap-3 rounded-xl border-3 border-ink bg-white p-3"
            >
              <Users className="h-5 w-5" strokeWidth={3} aria-hidden />
              <button
                className="flex-1 text-left font-bold underline"
                onClick={() => onPick(l.code)}
              >
                {l.name}
              </button>
              <span className="text-sm">
                {l.members} membre{l.members > 1 ? 's' : ''}
              </span>
              <code className="rounded bg-cream px-2 py-1 font-bold tracking-widest">{l.code}</code>
              <button
                className="btn !min-h-9 !py-1 text-sm"
                onClick={() => {
                  navigator.clipboard
                    .writeText(l.code)
                    .then(() => toast('Code copié'))
                    .catch(() => toast(`Code : ${l.code}`));
                }}
              >
                <Copy className="h-4 w-4" strokeWidth={3} aria-hidden />
                <span className="sr-only">Copier le code de {l.name}</span>
              </button>
              <button
                className="btn !min-h-9 !py-1 text-sm"
                disabled={busy}
                onClick={run(async () => {
                  await leaveLeague(l.code);
                  onPick('');
                  toast(`Tu as quitté ${l.name}`);
                })}
              >
                <LogOut className="h-4 w-4" strokeWidth={3} aria-hidden />
                <span className="sr-only">Quitter {l.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <form
          className="flex flex-col gap-2"
          onSubmit={run(async () => {
            const l = await createLeague(name);
            setName('');
            toast(`Ligue créée : code ${l.code}`);
          })}
        >
          <label htmlFor="league-name" className="font-bold">
            Créer une ligue
          </label>
          <input
            id="league-name"
            className="field"
            value={name}
            maxLength={24}
            minLength={3}
            required
            placeholder="Nom de la ligue"
            onChange={(e) => setName(e.target.value)}
          />
          <button className="btn btn-mint self-start" disabled={busy}>
            <Plus className="h-5 w-5" strokeWidth={3} aria-hidden /> Créer
          </button>
        </form>
        <form
          className="flex flex-col gap-2"
          onSubmit={run(async () => {
            const l = await joinLeague(code);
            setCode('');
            toast(`Bienvenue dans ${l.name}`);
          })}
        >
          <label htmlFor="league-code" className="font-bold">
            Rejoindre avec un code
          </label>
          <input
            id="league-code"
            className="field uppercase tracking-widest"
            value={code}
            maxLength={6}
            minLength={6}
            required
            autoComplete="off"
            placeholder="ABC123"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          <button className="btn btn-sky self-start" disabled={busy}>
            Rejoindre
          </button>
        </form>
      </div>
    </section>
  );
}
