import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { REALTIME_PATH, type ServerEnv } from '@stellar/shared';
import { resolveSession, SESSION_COOKIE } from './auth/session';
import type { Db } from './db/pool';
import type { DuelService } from './game/duels';

/** Valeur d'un cookie dans l'en-tête Cookie brut. */
export function cookieValue(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export interface Realtime {
  io: Server;
  /** Pilotes connectés en ce moment (métriques). */
  online: () => number;
  close: () => Promise<void>;
}

/**
 * Temps réel (Socket.IO, même origine que le site) : chaque connexion est authentifiée par la session du jeu et
 * rejoint le salon de son joueur. Le serveur y pousse la vue du duel à chaque changement ; aucune action de jeu ne
 * passe par là (elles passent par HTTP, avec les mêmes contrôles que le reste de l'API).
 */
export function attachRealtime(
  app: FastifyInstance,
  env: Pick<ServerEnv, 'PUBLIC_URL'>,
  db: Db,
  duels: DuelService,
): Realtime {
  const origin = new URL(env.PUBLIC_URL).origin;
  const io = new Server(app.server, {
    path: REALTIME_PATH,
    serveClient: false,
    cors: { origin, credentials: true },
    // Défense CSRF : une connexion venue d'un autre site est refusée d'emblée.
    allowRequest: (req, cb) => {
      const o = req.headers.origin;
      cb(null, !o || o === origin);
    },
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });
  const sockets = new Map<string, number>();

  io.use((socket, next) => {
    const token = cookieValue(socket.handshake.headers.cookie, SESSION_COOKIE);
    if (!token) return next(new Error('non connecté'));
    resolveSession(db, token).then(
      (s) => {
        if (!s) return next(new Error('non connecté'));
        (socket.data as { userId: string }).userId = s.userId;
        next();
      },
      () => next(new Error('indisponible')),
    );
  });

  io.on('connection', (socket) => {
    const { userId } = socket.data as { userId: string };
    void socket.join(`u:${userId}`);
    sockets.set(userId, (sockets.get(userId) ?? 0) + 1);
    if (sockets.get(userId) === 1) void duels.presence(userId).catch(() => undefined);
    socket.on('disconnect', () => {
      const n = (sockets.get(userId) ?? 1) - 1;
      if (n > 0) {
        sockets.set(userId, n);
        return;
      }
      sockets.delete(userId);
      void duels.presence(userId).catch(() => undefined);
    });
  });

  duels.bind({
    online: (userId) => sockets.has(userId),
    changed: (duelId, players) => {
      for (const userId of players) {
        if (!sockets.has(userId)) continue;
        duels.view(userId, duelId).then(
          (view) => io.to(`u:${userId}`).emit('duel', view),
          (err: unknown) => app.log.warn({ err }, 'vue du duel'),
        );
      }
    },
  });
  duels.startTimers();

  return {
    io,
    online: () => sockets.size,
    close: async () => {
      duels.stop();
      await io.close();
    },
  };
}
