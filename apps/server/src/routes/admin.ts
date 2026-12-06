import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AppError } from '../http-error';
import { requireUser } from '../plugins/session';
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

export function registerAdminRoutes(api: FastifyInstance, deps: { users: UserService }): void {
  api.get('/admin/me', async (req, reply) => {
    void reply.header('Cache-Control', 'no-store');
    const userId = await requireAdmin(req, deps.users);
    const u = await deps.users.get(userId);
    return { admin: true, name: u!.display_name };
  });
}
