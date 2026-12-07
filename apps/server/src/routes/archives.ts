import type { FastifyInstance } from 'fastify';
import { archiveListSchema, archivePlaySchema, attemptSchema } from '@stellar/shared';
import type { ArchiveService, EndlessService } from '../game/archives';
import type { PlayService } from '../game/play';
import { AppError } from '../http-error';
import { requireUser } from '../plugins/session';

/** Archives publiques (sans compte), parties rejouées hors classement, mode sans fin. */
export function registerArchiveRoutes(
  api: FastifyInstance,
  deps: { archives: ArchiveService; endless: EndlessService; plays: PlayService },
): void {
  const { archives, endless, plays } = deps;
  const limited = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

  api.get('/archives', async (req, reply) => {
    void reply.header('Cache-Control', 'public, max-age=300');
    return archives.days(archiveListSchema.parse(req.query).before);
  });
  api.get<{ Params: { day: string } }>('/archives/:day', async (req, reply) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.day)) {
      throw new AppError(404, 'aucune partie ce jour-là', 'not_found');
    }
    const view = await archives.day(req.params.day);
    void reply.header('Cache-Control', 'public, max-age=300');
    return view;
  });
  api.post('/archives/play', limited(30), async (req) => {
    const { day, round } = archivePlaySchema.parse(req.body);
    return plays.startArchive(requireUser(req), day, round);
  });

  api.post('/endless', limited(30), async (req) => endless.start(requireUser(req)));
  api.get<{ Params: { id: string } }>('/endless/:id', async (req) =>
    endless.view(requireUser(req), req.params.id),
  );
  api.post<{ Params: { id: string } }>('/endless/:id/answer', limited(120), async (req) =>
    endless.answer(requireUser(req), req.params.id, attemptSchema.parse(req.body).text),
  );
  api.post<{ Params: { id: string } }>('/endless/:id/pass', limited(60), async (req) =>
    endless.pass(requireUser(req), req.params.id),
  );
  api.post<{ Params: { id: string } }>('/endless/:id/next', limited(60), async (req) =>
    endless.next(requireUser(req), req.params.id),
  );
  api.post<{ Params: { id: string } }>('/endless/:id/stop', limited(30), async (req) =>
    endless.stop(requireUser(req), req.params.id),
  );
}
