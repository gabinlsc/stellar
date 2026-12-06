import type { FastifyInstance } from 'fastify';
import { attemptSchema, contestSchema, eventAnswerSchema, startRoundSchema } from '@stellar/shared';
import { requireUser } from '../plugins/session';
import type { PlayService } from '../game/play';

/** API de jeu. Rien n'est mis en cache : chaque réponse dépend de l'instant (chrono du serveur). */
export function registerGameRoutes(api: FastifyInstance, deps: { plays: PlayService }): void {
  const { plays } = deps;
  api.addHook('onSend', (req, reply, payload, done) => {
    if (req.url.startsWith('/api/day') || req.url.startsWith('/api/play'))
      void reply.header('Cache-Control', 'no-store');
    done(null, payload);
  });

  api.get('/day', async (req) => plays.dayView(req.userId));

  api.post('/play', async (req, reply) => {
    const userId = requireUser(req);
    const { round } = startRoundSchema.parse(req.body);
    const { play, created } = await plays.start(userId, round);
    return reply.code(created ? 201 : 200).send(play);
  });

  api.get<{ Params: { id: string } }>('/play/:id', async (req) =>
    plays.view(requireUser(req), req.params.id),
  );

  api.post<{ Params: { id: string } }>(
    '/play/:id/answer',
    { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } },
    async (req) => {
      const userId = requireUser(req);
      const { text } = attemptSchema.parse(req.body);
      return plays.answer(userId, req.params.id, text);
    },
  );

  api.post<{ Params: { id: string } }>('/play/:id/contest', async (req) =>
    plays.contest(requireUser(req), req.params.id, contestSchema.parse(req.body).position),
  );
  api.post<{ Params: { id: string } }>(
    '/play/:id/event',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req) =>
      plays.answerEvent(requireUser(req), req.params.id, eventAnswerSchema.parse(req.body).choice),
  );

  api.post<{ Params: { id: string } }>('/play/:id/pass', async (req) =>
    plays.pass(requireUser(req), req.params.id),
  );
  api.post<{ Params: { id: string } }>('/play/:id/next', async (req) =>
    plays.next(requireUser(req), req.params.id),
  );
}
