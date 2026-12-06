import type {
  AdminBatch,
  AdminBatchPage,
  AdminOverview,
  AdminQuestion,
  AttemptResponse,
  DayView,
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
