import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from '../http-error';
import { requireUser } from '../plugins/session';
import { batchDecisionSchema, excludeSchema, moderationDecisionSchema } from '@stellar/shared';
import type { ModerationService } from '../game/moderation';
import type { UserService } from '../users/service';

/**
 * Administration (validation de la banque de questions, modération des réponses) : réservée aux profils glsc.fr dont
 * l'identifiant figure dans ADMIN_PIDS (fichier .env du serveur). Un compte d'appareil n'est jamais administrateur.
 */
export async function requireAdmin(req: FastifyRequest, users: UserService): Promise<string> {
  const userId = requireUser(req);
  const u = await users.get(userId);
  if (!users.isAdmin(u)) throw new AppError(403, 'réservé à l’administration', 'forbidden');
  return userId;
}

export function registerAdminRoutes(
  api: FastifyInstance,
  deps: { users: UserService; moderation: ModerationService },
): void {
  const { moderation } = deps;
  const admin = (req: FastifyRequest) => requireAdmin(req, deps.users);
  api.addHook('onSend', (req, reply, payload, done) => {
    if (req.url.startsWith('/api/admin')) void reply.header('Cache-Control', 'no-store');
    done(null, payload);
  });

  api.get('/admin/overview', async (req) => {
    await admin(req);
    return moderation.overview();
  });
  api.get<{ Params: { batch: string }; Querystring: { page?: string } }>(
    '/admin/batches/:batch',
    async (req) => {
      await admin(req);
      return moderation.batchPage(req.params.batch, Number(req.query.page ?? 1) || 1);
    },
  );
  api.post<{ Params: { batch: string } }>('/admin/batches/:batch', async (req) => {
    await admin(req);
    return moderation.decideBatch(req.params.batch, batchDecisionSchema.parse(req.body).status);
  });
  api.get<{ Params: { id: string } }>('/admin/questions/:id', async (req) => {
    await admin(req);
    return moderation.question(req.params.id);
  });
  api.post<{ Params: { id: string } }>('/admin/questions/:id/exclude', async (req) => {
    await admin(req);
    return moderation.exclude(req.params.id, excludeSchema.parse(req.body).excluded);
  });
  api.get('/admin/moderation', async (req) => {
    await admin(req);
    return moderation.queue();
  });
  api.post('/admin/moderation', async (req) => {
    await admin(req);
    return moderation.decide(moderationDecisionSchema.parse(req.body));
  });
  api.get('/admin/moderation/export', async (req, reply) => {
    await admin(req);
    void reply.header('Content-Disposition', 'attachment; filename="stellar-moderation.json"');
    return moderation.decisionsExport();
  });

  api.get('/admin/me', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const userId = await requireAdmin(req, deps.users);
    const u = await deps.users.get(userId);
    return { admin: true, name: u!.display_name };
  });
}
