import type { ServerEnv } from '@stellar/shared';
import type { Db } from './db/pool';
import { AnswerBooks } from './game/answers';
import { ArchiveService, EndlessService } from './game/archives';
import { DailyService } from './game/daily';
import { DuelService } from './game/duels';
import { ModerationService } from './game/moderation';
import { PlayService, purgeAttempts } from './game/play';
import { ScoringService } from './game/scoring';
import { BoardService } from './social/boards';
import { ProgressService } from './social/progress';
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
  progress: ProgressService;
  boards: BoardService;
  duels: DuelService;
  archives: ArchiveService;
  endless: EndlessService;
}

export interface ServiceOptions {
  /** Horloge (tests : temps simulé). */
  now?: () => number;
  /** Hasard des coffres (tests : tirage fixé). */
  random?: () => number;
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
  const progress = new ProgressService(db, opts.now, opts.random);
  const boards = new BoardService(db, opts.now);
  const duels = new DuelService(db, daily, books, results, opts.now);
  const archives = new ArchiveService(db, books, opts.now);
  const endless = new EndlessService(db, books, opts.now);
  users.onMerge((tx, from, into) => plays.merge(tx, from, into));
  users.onMerge((tx, from, into) => progress.merge(tx, from, into));
  users.onMerge((tx, from, into) => endless.merge(tx, from, into));
  privacy.register({
    export: (d, userId) => progress.export(d, userId),
  });
  privacy.register({
    export: (d, userId) => boards.export(d, userId),
    erase: (tx, userId) => boards.erase(tx, userId),
  });
  privacy.register({
    export: (d, userId) => duels.export(d, userId),
  });
  privacy.register({
    export: (d, userId) => endless.export(d, userId),
  });
  privacy.register({
    export: (d, userId) => plays.export(d, userId),
    purge: (d) => purgeAttempts(d),
  });
  return {
    users,
    privacy,
    results,
    daily,
    plays,
    moderation,
    scoring,
    progress,
    boards,
    duels,
    archives,
    endless,
  };
}
