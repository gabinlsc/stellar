import type { FastifyInstance } from 'fastify';
import { attemptSchema, duelJoinSchema } from '@stellar/shared';
import type { DuelService } from '../game/duels';
import { requireUser } from '../plugins/session';

/** Duels (profils glsc.fr). Les actions passent par HTTP ; le temps réel ne fait que prévenir les pilotes. */
export function registerDuelRoutes(api: FastifyInstance, deps: { duels: DuelService }): void {
  const { duels } = deps;
  const limited = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

  api.get('/duels/current', async (req) => ({ duel: await duels.current(requireUser(req)) }));
  api.get('/duels/history', async (req) => duels.history(requireUser(req)));
  api.post('/duels/invite', limited(20), async (req) => duels.invite(requireUser(req)));
  api.post('/duels/random', limited(30), async (req) => duels.random(requireUser(req)));
  api.post('/duels/join', limited(30), async (req) =>
    duels.join(requireUser(req), duelJoinSchema.parse(req.body).code),
  );
  api.get<{ Params: { id: string } }>('/duels/:id', async (req) =>
    duels.view(requireUser(req), req.params.id),
  );
  api.post<{ Params: { id: string } }>('/duels/:id/answer', limited(120), async (req) =>
    duels.answer(requireUser(req), req.params.id, attemptSchema.parse(req.body).text),
  );
  api.post<{ Params: { id: string } }>('/duels/:id/pass', limited(60), async (req) =>
    duels.pass(requireUser(req), req.params.id),
  );
  api.post<{ Params: { id: string } }>('/duels/:id/leave', limited(30), async (req) =>
    duels.leave(requireUser(req), req.params.id),
  );
}
