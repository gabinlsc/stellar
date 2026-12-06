import type { ServerEnv } from '@stellar/shared';
import type { Db } from './db/pool';
import { ResultsService } from './social/results';
import { PrivacyService } from './users/privacy';
import { UserService } from './users/service';

/** Services métier, assemblés une fois (au démarrage, ou par test). */
export interface Services {
  users: UserService;
  privacy: PrivacyService;
  results: ResultsService;
}

export function createServices(env: ServerEnv, db: Db): Services {
  const users = new UserService(db, env.ADMIN_PIDS);
  const privacy = new PrivacyService(db);
  const results = new ResultsService(db, env.RESULTS_FILE);
  privacy.register({
    erase: (tx, userId) => results.erase(tx, userId),
    purge: () => results.purge(),
  });
  return { users, privacy, results };
}
