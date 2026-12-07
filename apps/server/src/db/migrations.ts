import type { Db } from './pool';

export interface Migration {
  id: string;
  sql: string;
}

/**
 * Migrations embarquées dans le bundle (aucun fichier à copier dans l'image Docker).
 * Règle : on n'édite JAMAIS une migration publiée, on en ajoute une nouvelle à la fin.
 */
export const MIGRATIONS: Migration[] = [
  {
    id: '001_base',
    sql: `
      -- Socle : rien de métier ici, chaque fonctionnalité ajoute ses propres tables.
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
    `,
  },
  {
    id: '002_users_sessions',
    sql: `
      -- Joueur : compte d'appareil (cookie seulement, sans compte) ou rattaché à un profil glsc.fr (glsc_pid).
      -- Aucune donnée d'identité civile : ni e-mail, ni nom, ni date de naissance.
      CREATE TABLE users (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        kind          text NOT NULL CHECK (kind IN ('device', 'profile')),
        display_name  text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 24),
        glsc_pid      text UNIQUE CHECK (glsc_pid ~ '^[0-9a-f]{16}$'),
        created_at    timestamptz NOT NULL DEFAULT now(),
        last_seen_at  timestamptz NOT NULL DEFAULT now(),
        CHECK ((kind = 'profile') = (glsc_pid IS NOT NULL))
      );
      CREATE INDEX users_device_seen_idx ON users (last_seen_at) WHERE kind = 'device';

      -- Sessions : seul le hash SHA-256 du jeton est stocké.
      CREATE TABLE sessions (
        token_hash  bytea PRIMARY KEY,
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at  timestamptz NOT NULL DEFAULT now(),
        expires_at  timestamptz NOT NULL
      );
      CREATE INDEX sessions_user_idx ON sessions (user_id);
      CREATE INDEX sessions_expiry_idx ON sessions (expires_at);
    `,
  },
  {
    id: '003_results_outbox',
    sql: `
      -- Boîte d'envoi des résultats pour games.glsc.fr : écrite dans la même transaction que le résultat, puis
      -- recopiée une seule fois dans results.jsonl par un écrivain unique.
      CREATE TABLE results_outbox (
        id          bigserial PRIMARY KEY,
        record      jsonb NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now(),
        written_at  timestamptz
      );
      CREATE INDEX results_outbox_pending_idx ON results_outbox (id) WHERE written_at IS NULL;
    `,
  },
  {
    id: '004_bank_and_plays',
    sql: `
      -- Banque de questions, importée depuis le dépôt privé (jamais servie telle quelle au site). Un lot se valide
      -- d'un coup dans l'admin ; seules les questions des lots validés entrent dans les parties.
      CREATE TABLE question_batches (
        batch        text PRIMARY KEY,
        status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        imported_at  timestamptz NOT NULL DEFAULT now(),
        reviewed_at  timestamptz
      );

      CREATE TABLE questions (
        id            text PRIMARY KEY,
        batch         text NOT NULL REFERENCES question_batches(batch),
        theme         text NOT NULL,
        difficulty    smallint NOT NULL CHECK (difficulty BETWEEN 1 AND 3),
        prompt        text NOT NULL,
        anecdote      text NOT NULL,
        source_title  text NOT NULL,
        source_url    text NOT NULL,
        event         jsonb,
        content_hash  text NOT NULL,
        -- Retirée de la banque (ou écartée par l'admin) : plus jamais programmée, l'historique reste.
        retired       boolean NOT NULL DEFAULT false,
        last_used     date,
        updated_at    timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX questions_batch_idx ON questions (batch);

      CREATE TABLE question_answers (
        question_id  text NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        id           text NOT NULL,
        label        text NOT NULL,
        variants     text[] NOT NULL DEFAULT '{}',
        prior_share  real NOT NULL CHECK (prior_share > 0 AND prior_share <= 1),
        person       boolean NOT NULL DEFAULT false,
        retired      boolean NOT NULL DEFAULT false,
        PRIMARY KEY (question_id, id)
      );

      -- Partie du jour : fixée une fois pour toutes à la première demande du jour, identique pour tous.
      CREATE TABLE daily_rounds (
        day          date NOT NULL,
        round        smallint NOT NULL CHECK (round BETWEEN 1 AND 3),
        position     smallint NOT NULL CHECK (position BETWEEN 1 AND 7),
        question_id  text NOT NULL REFERENCES questions(id),
        PRIMARY KEY (day, round, position),
        UNIQUE (day, question_id)
      );

      -- Une manche jouée. La partie classée est la première de chaque manche du jour (une seule par joueur).
      CREATE TABLE plays (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day              date NOT NULL,
        round            smallint NOT NULL CHECK (round BETWEEN 1 AND 3),
        ranked           boolean NOT NULL,
        -- asking : question affichée, chrono en cours ; between : question terminée, anecdote affichée ; finished.
        state            text NOT NULL CHECK (state IN ('asking', 'between', 'finished')),
        position         smallint NOT NULL DEFAULT 1 CHECK (position BETWEEN 1 AND 7),
        shown_at         timestamptz,
        paused_ms        integer NOT NULL DEFAULT 0,
        attempts         smallint NOT NULL DEFAULT 0,
        last_attempt_at  timestamptz,
        started_at       timestamptz NOT NULL DEFAULT now(),
        finished_at      timestamptz
      );
      CREATE UNIQUE INDEX plays_ranked_once ON plays (user_id, day, round) WHERE ranked;
      CREATE INDEX plays_day_idx ON plays (day, round) WHERE ranked;

      -- Bilan de chaque question d'une manche (réponse retenue ou rien).
      CREATE TABLE play_answers (
        play_id      uuid NOT NULL REFERENCES plays(id) ON DELETE CASCADE,
        position     smallint NOT NULL,
        question_id  text NOT NULL REFERENCES questions(id),
        answer_id    text,
        elapsed_ms   integer,
        last_second  boolean NOT NULL DEFAULT false,
        outcome      text NOT NULL CHECK (outcome IN ('answered', 'passed', 'timeout', 'exhausted', 'expired')),
        PRIMARY KEY (play_id, position)
      );
      CREATE INDEX play_answers_question_idx ON play_answers (question_id, answer_id);

      -- Tous les essais, acceptés ou non : les refusés alimentent la file de modération (réponses inconnues).
      CREATE TABLE attempts (
        id                 bigserial PRIMARY KEY,
        play_id            uuid NOT NULL REFERENCES plays(id) ON DELETE CASCADE,
        position           smallint NOT NULL,
        question_id        text NOT NULL REFERENCES questions(id),
        raw                text NOT NULL,
        normalized         text NOT NULL,
        normalize_version  smallint NOT NULL,
        answer_id          text,
        verdict            text NOT NULL CHECK (verdict IN ('accepted', 'refused', 'ambiguous', 'late')),
        elapsed_ms         integer,
        created_at         timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX attempts_question_idx ON attempts (question_id, normalized) WHERE answer_id IS NULL;
      CREATE INDEX attempts_play_idx ON attempts (play_id);
    `,
  },
  {
    id: '005_moderation',
    sql: `
      -- Question écartée par l'administrateur (indépendamment de l'import, qui ne touche pas à ce choix).
      ALTER TABLE questions ADD COLUMN excluded boolean NOT NULL DEFAULT false;
      -- Révision des décisions de modération : invalide le cache des réponses acceptées.
      ALTER TABLE questions ADD COLUMN mod_rev integer NOT NULL DEFAULT 0;

      -- Décisions de modération : une écriture inconnue (clé normalisée) acceptée ou refusée pour une question.
      -- Acceptée : rattachée à une réponse de la banque (autre écriture) ou nouvelle réponse « mod-… ».
      CREATE TABLE moderation_decisions (
        question_id  text NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
        key          text NOT NULL,
        decision     text NOT NULL CHECK (decision IN ('accept', 'reject')),
        answer_id    text,
        label        text,
        decided_at   timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (question_id, key),
        CHECK ((decision = 'accept') = (answer_id IS NOT NULL))
      );

      -- « Je conteste » : un joueur signale qu'une réponse refusée aurait dû être acceptée.
      CREATE TABLE contests (
        play_id     uuid NOT NULL REFERENCES plays(id) ON DELETE CASCADE,
        position    smallint NOT NULL,
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        question_id text NOT NULL REFERENCES questions(id),
        key         text NOT NULL,
        raw         text NOT NULL,
        status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
        created_at  timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (play_id, position)
      );
      CREATE INDEX contests_open_idx ON contests (question_id, key) WHERE status = 'open';
      CREATE INDEX contests_user_idx ON contests (user_id, created_at);
    `,
  },
  {
    id: '006_scoring',
    sql: `
      -- Rareté et points de chaque réponse : estimation au moment de la réponse, puis valeur définitive au recalcul
      -- de la nuit (share = part estimée des autres joueurs du jour, tier = niveau de rareté).
      ALTER TABLE play_answers ADD COLUMN share real;
      ALTER TABLE play_answers ADD COLUMN tier text;
      ALTER TABLE play_answers ADD COLUMN points integer NOT NULL DEFAULT 0;

      -- Score de la manche (points entiers ; la distance en découle). final : fixé par le recalcul de la nuit.
      ALTER TABLE plays ADD COLUMN score integer NOT NULL DEFAULT 0;
      ALTER TABLE plays ADD COLUMN final boolean NOT NULL DEFAULT false;
      -- Événement spatial (un au plus par manche) : pending (prévu après la question en cours), shown, won, lost.
      ALTER TABLE plays ADD COLUMN event_state text NOT NULL DEFAULT 'none'
        CHECK (event_state IN ('none', 'pending', 'shown', 'won', 'lost'));
      ALTER TABLE plays ADD COLUMN event_question text REFERENCES questions(id);
      ALTER TABLE plays ADD COLUMN event_shown_at timestamptz;
      ALTER TABLE plays DROP CONSTRAINT plays_state_check;
      ALTER TABLE plays ADD CONSTRAINT plays_state_check CHECK (state IN ('asking', 'between', 'event', 'finished'));

      -- Recalcul de la nuit : une ligne par journée calculée ; dirty quand la modération corrige après coup.
      CREATE TABLE day_scores (
        day          date PRIMARY KEY,
        computed_at  timestamptz NOT NULL DEFAULT now(),
        players      integer NOT NULL,
        dirty        boolean NOT NULL DEFAULT false
      );

      -- Classement définitif du jour : meilleure manche de chaque joueur. reported : déjà envoyé à results.jsonl.
      CREATE TABLE day_results (
        day       date NOT NULL,
        user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        play_id   uuid NOT NULL REFERENCES plays(id) ON DELETE CASCADE,
        score     integer NOT NULL,
        rank      integer NOT NULL,
        reported  boolean NOT NULL DEFAULT false,
        PRIMARY KEY (day, user_id)
      );
      CREATE INDEX day_results_rank_idx ON day_results (day, rank);
    `,
  },
  {
    id: '007_progress_social',
    sql: `
      -- Crédits virtuels (jamais achetables, sans valeur) et apparence du vaisseau choisie.
      ALTER TABLE users ADD COLUMN credits integer NOT NULL DEFAULT 0 CHECK (credits >= 0);
      ALTER TABLE users ADD COLUMN skin text NOT NULL DEFAULT 'classique';

      -- Mouvements de crédits : une ligne par gain ou dépense ; (reason, ref) unique par joueur, ce qui rend chaque
      -- gain idempotent (une manche, une quête d'un jour, un succès ne rapportent qu'une fois).
      CREATE TABLE credit_ledger (
        id          bigserial PRIMARY KEY,
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        delta       integer NOT NULL,
        reason      text NOT NULL CHECK (reason IN ('round', 'quest', 'achievement', 'chest', 'skin')),
        ref         text NOT NULL,
        created_at  timestamptz NOT NULL DEFAULT now(),
        UNIQUE (user_id, reason, ref)
      );

      CREATE TABLE user_skins (
        user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        skin         text NOT NULL,
        acquired_at  timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, skin)
      );
      CREATE TABLE user_achievements (
        user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        id         text NOT NULL,
        earned_at  timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, id)
      );
      CREATE TABLE user_cards (
        user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        id           text NOT NULL,
        unlocked_at  timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, id)
      );
      CREATE TABLE user_quests (
        user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day       date NOT NULL,
        quest     text NOT NULL,
        done_at   timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, day, quest)
      );

      -- Ligues privées (profils glsc.fr) : un code de 6 caractères à partager.
      CREATE TABLE leagues (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code        text NOT NULL UNIQUE CHECK (code ~ '^[A-Z2-9]{6}$'),
        name        text NOT NULL CHECK (char_length(name) BETWEEN 3 AND 24),
        owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at  timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE league_members (
        league_id  uuid NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
        user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        joined_at  timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (league_id, user_id)
      );
      CREATE INDEX league_members_user_idx ON league_members (user_id);
      CREATE INDEX plays_user_day_idx ON plays (user_id, day) WHERE ranked;
    `,
  },
  {
    id: '008_duels',
    sql: `
      -- Duels en temps réel (profils glsc.fr). Postgres est la seule vérité : l'état se déduit de la ligne et de
      -- l'horloge, ce qui survit à un redémarrage et aux déconnexions.
      CREATE TABLE duels (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        kind         text NOT NULL CHECK (kind IN ('invite', 'random')),
        code         text UNIQUE CHECK (code ~ '^[A-Z2-9]{6}$'),
        status       text NOT NULL CHECK (status IN ('waiting', 'asking', 'reveal', 'finished', 'cancelled')),
        day          date NOT NULL,
        round        smallint NOT NULL CHECK (round BETWEEN 1 AND 3),
        player_a     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        player_b     uuid REFERENCES users(id) ON DELETE CASCADE CHECK (player_b <> player_a),
        position     smallint NOT NULL DEFAULT 0,
        -- Début de la phase en cours (question : moment où elle s'affiche, compte à rebours compris).
        phase_at     timestamptz NOT NULL,
        forfeit_by   uuid,
        winner       uuid,
        created_at   timestamptz NOT NULL DEFAULT now(),
        finished_at  timestamptz
      );
      CREATE INDEX duels_active_idx ON duels (status, phase_at) WHERE status IN ('waiting', 'asking', 'reveal');
      CREATE INDEX duels_a_idx ON duels (player_a, created_at DESC);
      CREATE INDEX duels_b_idx ON duels (player_b, created_at DESC);

      -- Réponse de chaque pilote à chaque question (jamais comptée dans la rareté de la partie du jour).
      CREATE TABLE duel_answers (
        duel_id          uuid NOT NULL REFERENCES duels(id) ON DELETE CASCADE,
        user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        position         smallint NOT NULL CHECK (position BETWEEN 1 AND 7),
        question_id      text NOT NULL,
        attempts         smallint NOT NULL DEFAULT 0,
        last_attempt_at  timestamptz,
        done             boolean NOT NULL DEFAULT false,
        answer_id        text,
        share            double precision,
        tier             text,
        points           integer NOT NULL DEFAULT 0,
        elapsed_ms       integer,
        PRIMARY KEY (duel_id, user_id, position)
      );
    `,
  },
  {
    id: '009_endless',
    sql: `
      -- Mode sans fin : questions déjà parues (archives), hors classement, trois vies.
      CREATE TABLE endless_runs (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        state            text NOT NULL CHECK (state IN ('asking', 'between', 'over')),
        position         integer NOT NULL DEFAULT 1,
        question_id      text NOT NULL,
        shown_at         timestamptz,
        paused_ms        integer NOT NULL DEFAULT 0,
        attempts         smallint NOT NULL DEFAULT 0,
        last_attempt_at  timestamptz,
        lives            smallint NOT NULL,
        found            integer NOT NULL DEFAULT 0,
        score            integer NOT NULL DEFAULT 0,
        created_at       timestamptz NOT NULL DEFAULT now(),
        finished_at      timestamptz
      );
      CREATE UNIQUE INDEX endless_one_active ON endless_runs (user_id) WHERE state <> 'over';
      CREATE INDEX endless_user_idx ON endless_runs (user_id, score DESC);
      CREATE TABLE endless_answers (
        run_id       uuid NOT NULL REFERENCES endless_runs(id) ON DELETE CASCADE,
        position     integer NOT NULL,
        question_id  text NOT NULL,
        answer_id    text,
        tier         text,
        points       integer NOT NULL DEFAULT 0,
        outcome      text NOT NULL CHECK (outcome IN ('answered', 'passed', 'timeout', 'exhausted')),
        PRIMARY KEY (run_id, position)
      );
    `,
  },
  {
    id: '010_live_rarity',
    sql: `
      -- Rareté en direct : chaque réponse d'une manche classée porte son jour, pour compter les réponses du jour à une
      -- question sans joindre toutes les manches (requête la plus coûteuse à la ruée de minuit, voir tools/load).
      ALTER TABLE play_answers ADD COLUMN live_day date;
      UPDATE play_answers a SET live_day = p.day FROM plays p WHERE p.id = a.play_id AND p.ranked;
      CREATE INDEX play_answers_live_idx ON play_answers (question_id, live_day, answer_id)
        WHERE live_day IS NOT NULL;
    `,
  },
];

const LOCK_KEY = 7_830_527;

export async function migrate(
  db: Db,
  log: (msg: string) => void = () => {},
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<string[]> {
  const client = await db.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
    );
    const done = new Set(
      (await client.query<{ id: string }>('SELECT id FROM schema_migrations')).rows.map(
        (r) => r.id,
      ),
    );
    for (const m of migrations) {
      if (done.has(m.id)) continue;
      log(`migration ${m.id}`);
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
        await client.query('COMMIT');
        applied.push(m.id);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => undefined);
    client.release();
  }
  return applied;
}
