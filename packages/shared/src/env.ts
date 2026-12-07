import { z } from 'zod';

/**
 * Variables d'environnement typées et validées au démarrage (fail-fast) : le serveur refuse de démarrer avec une
 * configuration invalide plutôt que de tourner en mode dégradé sans le dire.
 */

const url = (protocols: string[]) =>
  z
    .string()
    .url()
    .refine((v) => protocols.some((p) => v.startsWith(`${p}:`)), {
      message: `doit commencer par ${protocols.join(' ou ')}`,
    });

/** Identifiant d'un profil glsc.fr. */
export const PID_RE = /^[0-9a-f]{16}$/;

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v === '' ? undefined : v));

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  SERVER_HOST: z.string().default('0.0.0.0'),
  SERVER_PORT: z.coerce.number().int().min(1).max(65535).default(3001),

  /** URL publique du site (contrôle d'Origin, CORS du temps réel, cookies Secure). */
  PUBLIC_URL: url(['http', 'https']).default('http://localhost:3000'),

  DATABASE_URL: url(['postgres', 'postgresql']),
  REDIS_URL: url(['redis', 'rediss']),
  /**
   * Connexions Postgres du serveur. 10 font attendre les requêtes à la ruée de minuit (test de charge,
   * tools/load/run.mjs) ; 20 restent loin des 100 connexions par défaut de Postgres.
   */
  DB_POOL_MAX: z.coerce.number().int().min(2).max(90).default(20),

  /**
   * Secret maître, généré sur le serveur par deploy.sh. Des sous-clés en sont dérivées (HMAC avec une étiquette) :
   * empreinte des adresses IP, jetons de session.
   */
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET doit faire au moins 32 caractères'),

  /** Jeton d'accès à /metrics depuis l'extérieur du réseau privé (facultatif). */
  METRICS_TOKEN: z
    .string()
    .min(16)
    .optional()
    .or(z.literal('').transform(() => undefined)),

  /**
   * Profils des jeux de glsc.fr (service « profiles », adresse interne, ex. http://profiles:3301) : un joueur connecté
   * à son profil sur games.glsc.fr l'est aussi ici (cookie glsc_sid posé sur *.glsc.fr). Absent : invités seulement.
   */
  PROFILES_URL: optionalString.pipe(url(['http', 'https']).optional()),
  /** Fichier où ajouter chaque partie terminée (JSONL, lu par la sonde des classements de games.glsc.fr). */
  RESULTS_FILE: optionalString,
  /** Comptes d'appareil créés par heure et par adresse IP (anti-abus : chaque compte pèse dans la rareté). */
  GUEST_SIGNUPS_PER_HOUR: z.coerce.number().int().min(1).max(100_000).default(20),
  /**
   * Dossier de la banque de questions (fichiers lot-NNN.json du dépôt privé stellar-questions), importé au démarrage.
   * Absent : aucune question, aucune partie (l'accueil le dit).
   */
  BANK_DIR: optionalString,
  /**
   * Tests et développement seulement : valide d'office les lots dont TOUTES les questions commencent par « [Test] »
   * (banque d'essai générée). Une vraie question n'est jamais validée ainsi : elle passe toujours par l'admin.
   */
  BANK_AUTO_APPROVE_TEST: z
    .enum(['0', '1', ''])
    .optional()
    .transform((v) => v === '1'),
  /**
   * Profils glsc.fr administrateurs (identifiants à 16 caractères hexadécimaux, séparés par des virgules) : validation
   * de la banque de questions et modération des réponses. Vide : aucun administrateur.
   */
  ADMIN_PIDS: z
    .string()
    .optional()
    .transform((v, ctx) => {
      const list = (v ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      for (const pid of list) {
        if (!PID_RE.test(pid)) {
          ctx.addIssue({ code: 'custom', message: `identifiant de profil invalide : ${pid}` });
          return z.NEVER;
        }
      }
      return [...new Set(list)];
    }),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuration invalide :\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    this.name = 'EnvError';
  }
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    throw new EnvError(result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  return result.data;
}
