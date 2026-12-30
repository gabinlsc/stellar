'use client';

import type { LeaderboardView, LeagueView, Period, SeasonView } from '@stellar/shared';
import { PERIODS, formatKm, scoreToKm } from '@stellar/shared';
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
    <>
      <section className="stack" aria-labelledby="board">
        <h2 id="board" className="sr-only">
          Tableau
        </h2>
        <div className="row">
          <div role="group" aria-label="Période" className="switch">
            {PERIODS.map((p) => (
              <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>
                {PERIOD_LABEL[p]}
              </button>
            ))}
          </div>
          {leagues.length > 0 && (
            <label className="league-pick">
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
          <p aria-busy="true">Calcul des distances…</p>
        ) : (
          <>
            <p>
              {board.from === board.to
                ? `Le ${dateFr(board.from)}`
                : `Du ${dateFr(board.from)} au ${dateFr(board.to)}`}
              , {board.players} joueur{board.players > 1 ? 's' : ''}
              {board.league ? `, ligue ${board.league.name}` : ''}.
              {board.final
                ? ''
                : ' C’est une estimation : les scores sont recalculés chaque nuit selon les réponses de tout le monde.'}
            </p>
            {board.top.length === 0 ? (
              <p className="sheet">Personne n’est encore classé sur cette période.</p>
            ) : (
              <table className="sheet board">
                <thead>
                  <tr>
                    <th scope="col">Rang</th>
                    <th scope="col">Pilote</th>
                    <th scope="col" className="num">
                      Score
                    </th>
                    <th scope="col" className="num wide">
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
                        <td colSpan={4}>…</td>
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
          <p>
            Seuls les profils glsc.fr apparaissent au classement.
            {me.glsc && (
              <>
                {' '}
                <a href={me.glsc.profileUrl}>Connecter mon profil</a>
              </>
            )}
          </p>
        )}
      </section>

      {isProfile && <Leagues leagues={leagues} reload={loadLeagues} onPick={setLeague} />}

      <section className="stack" aria-labelledby="seasons">
        <h2 id="seasons">Saisons passées</h2>
        <p>
          {seasons.length === 0
            ? 'La première saison est en cours. Elle dure un mois, et le meilleur cumul l’emporte.'
            : 'Une saison dure un mois : le meilleur cumul l’emporte, pour la gloire.'}
        </p>
        {seasons.length > 0 && (
          <ul className="seasons">
            {seasons.map((s) => (
              <li key={s.month} className="sheet">
                <h3>{monthFr(s.month)}</h3>
                <ol className="lines">
                  {s.podium.map((p) => (
                    <li key={p.rank}>
                      <span className="who">{p.rank === 1 ? '1er' : `${p.rank}e`}</span>
                      <strong className="grow">{p.name}</strong>
                      <span className="num">{p.score}</span>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Row({ row, period }: { row: LeaderboardView['top'][number]; period: Period }) {
  return (
    <tr data-me={row.me}>
      <td className="num-left">{row.rank}</td>
      <td>
        {row.name}
        {row.me && <span className="sr-only"> (toi)</span>}
        {period !== 'day' && (
          <span className="days-played">
            {row.days} jour{row.days > 1 ? 's' : ''}
          </span>
        )}
      </td>
      <td className="num">{row.score}</td>
      <td className="num wide">{period === 'day' ? formatKm(scoreToKm(row.score)) : ''}</td>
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
    <section className="stack" aria-labelledby="leagues">
      <h2 id="leagues">Mes ligues</h2>
      <p>
        Une ligue, c’est un classement entre amis. Partage son code à 6 caractères pour les inviter.
      </p>
      {leagues.length > 0 && (
        <ul className="sheet lines">
          {leagues.map((l) => (
            <li key={l.code}>
              <button className="link grow" onClick={() => onPick(l.code)}>
                {l.name}
              </button>
              <span className="muted">
                {l.members} membre{l.members > 1 ? 's' : ''}
              </span>
              <code className="code">{l.code}</code>
              <button
                className="btn"
                onClick={() => {
                  navigator.clipboard
                    .writeText(l.code)
                    .then(() => toast('Code copié'))
                    .catch(() => toast(`Code : ${l.code}`));
                }}
              >
                Copier<span className="sr-only"> le code de {l.name}</span>
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={run(async () => {
                  await leaveLeague(l.code);
                  onPick('');
                  toast(`Tu as quitté ${l.name}`);
                })}
              >
                Quitter<span className="sr-only"> {l.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="two">
        <form
          className="inline-form"
          onSubmit={run(async () => {
            const l = await createLeague(name);
            setName('');
            toast(`Ligue créée : code ${l.code}`);
          })}
        >
          <label>
            Créer une ligue
            <input
              className="field"
              value={name}
              maxLength={24}
              minLength={3}
              required
              placeholder="Nom de la ligue"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button className="btn" disabled={busy}>
            Créer
          </button>
        </form>
        <form
          className="inline-form"
          onSubmit={run(async () => {
            const l = await joinLeague(code);
            setCode('');
            toast(`Bienvenue dans ${l.name}`);
          })}
        >
          <label>
            Rejoindre avec un code
            <input
              className="field code-field"
              value={code}
              maxLength={6}
              minLength={6}
              required
              autoComplete="off"
              placeholder="ABC123"
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </label>
          <button className="btn" disabled={busy}>
            Rejoindre
          </button>
        </form>
      </div>
    </section>
  );
}
