import type { ServerEnv } from '@stellar/shared';
import type { Db } from './db/pool';
import { AnswerBooks } from './game/answers';
import { DailyService } from './game/daily';
import { ModerationService } from './game/moderation';
import { PlayService, purgeAttempts } from './game/play';
import { ScoringService } from './game/scoring';
import { ResultsService } from './social/results';
import { PrivacyService } from './users/privacy';
import { UserService } from './users/service';

/** Services métier, assemblés une fois (au démarrage, ou par test). */
export interface Services {
  users: UserService;
  privacy: PrivacyService;
  results: ResultsService;
  daily: DailyService;
  plays: PlayService;
  moderation: ModerationService;
  scoring: ScoringService;
}

export interface ServiceOptions {
  /** Horloge (tests : temps simulé). */
  now?: () => number;
}

export function createServices(env: ServerEnv, db: Db, opts: ServiceOptions = {}): Services {
  const users = new UserService(db, env.ADMIN_PIDS);
  const privacy = new PrivacyService(db);
  const results = new ResultsService(db, env.RESULTS_FILE);
  privacy.register({
    erase: (tx, userId) => results.erase(tx, userId),
    purge: () => results.purge(),
  });
  const daily = new DailyService(db);
  const books = new AnswerBooks();
  const scoring = new ScoringService(db, results, opts.now);
  const plays = new PlayService(db, daily, books, scoring, opts.now);
  const moderation = new ModerationService(db, books, daily, scoring, opts.now);
  users.onMerge((tx, from, into) => plays.merge(tx, from, into));
  privacy.register({
    export: (d, userId) => plays.export(d, userId),
    purge: (d) => purgeAttempts(d),
  });
  return { users, privacy, results, daily, plays, moderation, scoring };
}
