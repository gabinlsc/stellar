import type {
  AdminBatch,
  AdminBatchPage,
  AdminOverview,
  AdminQuestion,
  ArchiveDay,
  ArchiveView,
  AttemptResponse,
  ChestResult,
  DayView,
  DuelAnswerResponse,
  DuelHistoryRow,
  DuelView,
  EndlessAttempt,
  EndlessView,
  LeaderboardView,
  LeagueView,
  Period,
  ProgressView,
  SeasonView,
  MeResponse,
  ModerationItem,
  ModerationResult,
  PlayView,
} from '@stellar/shared';

/** Relatif : le proxy (nginx ou Caddy en production, le rewrite Next en dev) route /api vers le serveur. */
const API = '/api';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      credentials: 'same-origin',
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, 'Connexion impossible : vérifie ton réseau.');
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
    const msg = err?.error ?? `Erreur ${res.status}`;
    throw new ApiError(res.status, msg.charAt(0).toUpperCase() + msg.slice(1), err?.code);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Réponse de /me avec les sections de STELLAR (ajoutées au fil des phases). */
export type Me = MeResponse;

export const fetchMe = () => request<Me>('GET', '/me');
/** Entrée sans compte : crée le compte de cet appareil (pseudo facultatif). */
export const enterOnDevice = (name = '') =>
  request<Me>('POST', '/auth/device', name.trim() ? { name } : {});
export const rename = (name: string) => request<Me>('PATCH', '/me', { name });
export const logout = () => request<{ ok: true }>('POST', '/auth/logout');
export const deleteAccount = (confirm: string) =>
  request<{ ok: true }>('DELETE', '/me', { confirm });
/** Téléchargement direct (navigation) : le navigateur enregistre le fichier JSON. */
export const EXPORT_URL = `${API}/me/export`;

// ---------- Jeu ----------

export const fetchDay = () => request<DayView>('GET', '/day');
/** Commence (ou reprend) la manche classée du jour. */
export const startRound = (round: number) => request<PlayView>('POST', '/play', { round });
export const fetchPlay = (id: string) => request<PlayView>('GET', `/play/${id}`);
export const sendAnswer = (id: string, text: string) =>
  request<AttemptResponse>('POST', `/play/${id}/answer`, { text });
export const passQuestion = (id: string) => request<PlayView>('POST', `/play/${id}/pass`);
export const nextQuestion = (id: string) => request<PlayView>('POST', `/play/${id}/next`);
export const answerEvent = (id: string, choice: boolean | number) =>
  request<PlayView>('POST', `/play/${id}/event`, { choice });
export const contestAnswer = (id: string, position: number) =>
  request<PlayView>('POST', `/play/${id}/contest`, { position });

// ---------- Administration ----------

export const adminOverview = () => request<AdminOverview>('GET', '/admin/overview');
export const adminBatch = (batch: string, page: number) =>
  request<AdminBatchPage>('GET', `/admin/batches/${batch}?page=${page}`);
export const adminDecideBatch = (batch: string, status: AdminBatch['status']) =>
  request<AdminBatch>('POST', `/admin/batches/${batch}`, { status });
export const adminQuestion = (id: string) =>
  request<AdminQuestion>('GET', `/admin/questions/${id}`);
export const adminExclude = (id: string, excluded: boolean) =>
  request<AdminQuestion>('POST', `/admin/questions/${id}/exclude`, { excluded });
export const adminQueue = () => request<ModerationItem[]>('GET', '/admin/moderation');
export const adminDecide = (
  body:
    | { questionId: string; key: string; decision: 'reject' }
    | {
        questionId: string;
        key: string;
        decision: 'accept';
        answerId: string | null;
        label?: string;
      },
) => request<ModerationResult>('POST', '/admin/moderation', body);
export const ADMIN_EXPORT_URL = `${API}/admin/moderation/export`;

// ---------- Progression ----------

export const fetchProgress = () => request<ProgressView>('GET', '/progress');
export const equipSkin = (skin: string) =>
  request<ProgressView>('POST', '/progress/skin', { skin });
export const buySkin = (skin: string) => request<ProgressView>('POST', '/progress/buy', { skin });
export const openChest = () => request<ChestResult>('POST', '/progress/chest');

// ---------- Classements et ligues ----------

export const fetchLeaderboard = (period: Period, league?: string) =>
  request<LeaderboardView>(
    'GET',
    `/leaderboard?period=${period}${league ? `&league=${encodeURIComponent(league)}` : ''}`,
  );
export const fetchSeasons = () => request<SeasonView[]>('GET', '/seasons');
export const fetchLeagues = () => request<LeagueView[]>('GET', '/leagues');
export const createLeague = (name: string) => request<LeagueView>('POST', '/leagues', { name });
export const joinLeague = (code: string) => request<LeagueView>('POST', '/leagues/join', { code });
export const leaveLeague = (code: string) =>
  request<void>('DELETE', `/leagues/${encodeURIComponent(code)}`);

// ---------- Duels ----------

export const fetchCurrentDuel = () => request<{ duel: DuelView | null }>('GET', '/duels/current');
export const fetchDuel = (id: string) => request<DuelView>('GET', `/duels/${id}`);
export const fetchDuelHistory = () => request<DuelHistoryRow[]>('GET', '/duels/history');
export const inviteDuel = () => request<DuelView>('POST', '/duels/invite');
export const randomDuel = () => request<DuelView>('POST', '/duels/random');
export const joinDuel = (code: string) => request<DuelView>('POST', '/duels/join', { code });
export const answerDuel = (id: string, text: string) =>
  request<DuelAnswerResponse>('POST', `/duels/${id}/answer`, { text });
export const passDuel = (id: string) => request<DuelView>('POST', `/duels/${id}/pass`);
export const leaveDuel = (id: string) => request<DuelView>('POST', `/duels/${id}/leave`);

// ---------- Archives, mode sans fin ----------

export const fetchArchives = (before?: string) =>
  request<ArchiveDay[]>('GET', `/archives${before ? `?before=${before}` : ''}`);
export const fetchArchive = (day: string) => request<ArchiveView>('GET', `/archives/${day}`);
export const playArchive = (day: string, round: number) =>
  request<PlayView>('POST', '/archives/play', { day, round });
export const startEndless = () => request<EndlessView>('POST', '/endless');
export const fetchEndless = (id: string) => request<EndlessView>('GET', `/endless/${id}`);
export const answerEndless = (id: string, text: string) =>
  request<EndlessAttempt>('POST', `/endless/${id}/answer`, { text });
export const passEndless = (id: string) => request<EndlessView>('POST', `/endless/${id}/pass`);
export const nextEndless = (id: string) => request<EndlessView>('POST', `/endless/${id}/next`);
export const stopEndless = (id: string) => request<EndlessView>('POST', `/endless/${id}/stop`);
