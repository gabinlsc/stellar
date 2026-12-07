import { parseServerEnv } from '@stellar/shared';
import { buildApp } from './app';
import { createPool } from './db/pool';
import { migrate } from './db/migrations';
import { Metrics } from './metrics';
import { createRedis, redisIsUp } from './redis';
import { createServices } from './services';
import { attachRealtime } from './realtime';
import { importBank, readBank } from './bank/importer';

async function main(): Promise<void> {
  const env = parseServerEnv(process.env);
  const pool = createPool(env.DATABASE_URL, env.DB_POOL_MAX);
  await migrate(pool, (m) => console.log(`[db] ${m}`));
  const redis = createRedis(env.REDIS_URL, (m) => console.log(`[redis] ${m}`));
  const metrics = new Metrics();
  metrics.bind({ redisUp: () => redisIsUp(redis) });

  const services = createServices(env, pool);
  // Banque de questions : importée à chaque démarrage (idempotent). Un fichier invalide n'empêche pas de servir
  // les questions déjà en base.
  if (env.BANK_DIR) {
    try {
      const report = await importBank(pool, await readBank(env.BANK_DIR), {
        autoApproveTest: env.BANK_AUTO_APPROVE_TEST,
      });
      console.log(`[banque] ${JSON.stringify(report)}`);
    } catch (err) {
      console.error(`[banque] import refusé : ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    console.log('[banque] BANK_DIR absent : aucune question importée');
  }
  const app = await buildApp(env, { db: pool, redis, metrics, services });
  const realtime = attachRealtime(app, env, pool, services.duels);
  metrics.bind({ redisUp: () => redisIsUp(redis), online: realtime.online });
  if (env.PROFILES_URL) app.log.info('profils des jeux de glsc.fr activés');
  if (env.RESULTS_FILE) app.log.info({ file: env.RESULTS_FILE }, 'résultats de games.glsc.fr');

  // ---- Tâches de fond (non bloquantes, sans chevauchement) ----
  const every = (ms: number, name: string, fn: () => Promise<unknown>) => {
    let running = false;
    const t = setInterval(() => {
      if (running) return;
      running = true;
      fn()
        .catch((err: unknown) => app.log.warn({ err }, `tâche ${name}`))
        .finally(() => {
          running = false;
        });
    }, ms);
    t.unref();
  };
  // Résultats pour games.glsc.fr : séances closes puis écriture dans results.jsonl (une fois chacune).
  if (services.results.enabled) {
    await services.results.flush();
    every(30_000, 'résultats', async () => {
      await services.results.flush();
    });
  }
  // Recalcul de la nuit : dès que la journée est close (minuit + délai de grâce), puis après chaque correction.
  every(60_000, 'recalcul', async () => {
    const days = await services.scoring.tick(services.plays);
    if (days.length) app.log.info({ days }, 'journées recalculées');
  });
  // Duels : filet de sécurité des minuteries (et reprise des duels en cours après un redémarrage).
  every(2_000, 'duels', () => services.duels.tick());
  // RGPD : sessions expirées, comptes d'appareil inaccessibles, données anciennes.
  every(3_600_000, 'purge', async () => {
    const done = await services.privacy.purge();
    app.log.info({ purge: done }, 'conservation limitée');
  });

  // Une promesse rejetée sans gestionnaire est journalisée ; une exception non rattrapée laisse le processus dans un
  // état inconnu : on quitte, Docker redémarre le conteneur.
  process.on('unhandledRejection', (reason) =>
    app.log.error({ err: reason }, 'promesse rejetée non gérée'),
  );
  process.on('uncaughtException', (err) => {
    app.log.fatal({ err }, 'exception non rattrapée : arrêt');
    process.exit(1);
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      app.log.info({ signal }, 'arrêt demandé');
      void (async () => {
        try {
          await realtime.close();
          await app.close();
          redis.disconnect();
          await pool.end();
          process.exit(0);
        } catch {
          process.exit(1);
        }
      })();
    });
  }

  await app.listen({ host: env.SERVER_HOST, port: env.SERVER_PORT });
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
