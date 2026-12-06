import type { FastifyInstance } from 'fastify';
import {
  createLeagueSchema,
  joinLeagueSchema,
  leaderboardQuerySchema,
  skinSchema,
} from '@stellar/shared';
import { requireUser } from '../plugins/session';
import type { BoardService } from '../social/boards';
import type { ProgressService } from '../social/progress';

/** Progression (tous les joueurs), classements et ligues (profils glsc.fr). */
export function registerSocialRoutes(
  api: FastifyInstance,
  deps: { progress: ProgressService; boards: BoardService },
): void {
  const { progress, boards } = deps;

  api.get('/progress', async (req) => progress.view(requireUser(req)));
  api.post('/progress/skin', async (req) =>
    progress.equip(requireUser(req), skinSchema.parse(req.body).skin),
  );
  api.post(
    '/progress/buy',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req) => progress.buy(requireUser(req), skinSchema.parse(req.body).skin),
  );
  api.post(
    '/progress/chest',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req) => progress.chest(requireUser(req)),
  );

  api.get('/leaderboard', async (req) =>
    boards.leaderboard(req.userId, leaderboardQuerySchema.parse(req.query)),
  );
  api.get('/seasons', async () => boards.seasons());

  api.get('/leagues', async (req) => boards.leagues(requireUser(req)));
  api.post(
    '/leagues',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (req, reply) =>
      reply
        .code(201)
        .send(await boards.create(requireUser(req), createLeagueSchema.parse(req.body).name)),
  );
  api.post(
    '/leagues/join',
    { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } },
    async (req) => boards.join(requireUser(req), joinLeagueSchema.parse(req.body).code),
  );
  api.delete<{ Params: { code: string } }>('/leagues/:code', async (req, reply) => {
    await boards.leave(requireUser(req), req.params.code);
    return reply.code(204).send();
  });
}
