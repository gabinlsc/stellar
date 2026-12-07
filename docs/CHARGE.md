# Test de charge

Script : [`tools/load/run.mjs`](../tools/load/run.mjs). Il simule la ruée de minuit et des duels en temps réel contre
une pile locale (banque d'essai de 300 questions), **jamais contre la production**.

- **Joueurs de minuit** : chacun entre sans compte, charge sa journée, joue la manche 1 en entier (7 réponses après
  1,5 à 5 s de réflexion, l'événement spatial, 0,3 à 1,2 s avant chaque question suivante), puis ouvre le classement
  du jour. Les arrivées sont étalées sur 10 secondes.
- **Duellistes** : connectés à un profil glsc.fr (service de profils factice des tests), ils ouvrent une connexion
  Socket.IO, cherchent un adversaire au hasard et jouent les 7 questions au fil des vues poussées par le serveur.

Le rythme est volontairement plus serré que la réalité (un vrai joueur lit l'anecdote et réfléchit plus longtemps) :
c'est une borne haute de la charge.

## Résultats (7 décembre 2026)

Machine de test : 4 processeurs virtuels, 15 Go de mémoire. **Tout tourne sur la même machine** : le générateur de
charge, le serveur (un seul process Node), Postgres 16 et Redis 7.

### 2 000 joueurs à minuit et 200 duellistes

Toutes les manches (2 000) et tous les duels (100, soit 200 pilotes) vont au bout, **aucune erreur**, environ
500 requêtes par seconde au pic.

| Route                        |      n |     p50 |     p95 |       p99 |   max |
| ---------------------------- | -----: | ------: | ------: | --------: | ----: |
| `POST /api/auth/device`      |  2 000 |      24 |     826 |       860 |   892 |
| `GET /api/me`                |  2 200 |      23 |     932 |     1 023 | 1 091 |
| `GET /api/day`               |  2 000 |      16 |     755 |       793 |   829 |
| `POST /api/play`             |  2 000 |      35 |   1 466 |     1 546 | 1 568 |
| `POST /api/play/:id/answer`  | 14 000 |     244 |     557 |       675 |   728 |
| `POST /api/play/:id/next`    | 14 000 |     277 |     565 |       672 |   742 |
| `POST /api/play/:id/event`   |  2 000 |     390 |     647 |       684 |   713 |
| `GET /api/leaderboard`       |  2 000 |       4 |      85 |       247 |   419 |
| `POST /api/duels/random`     |    200 |      65 |   1 304 |     1 376 | 1 378 |
| `POST /api/duels/:id/answer` |  1 200 |       6 |      43 |       162 |   289 |
| **Toutes les requêtes**      | 41 600 | **199** | **631** | **1 066** | 1 568 |

Latences en millisecondes. Une manche complète dure 34 s en médiane, un duel 69 s (compte à rebours et dévoilements
compris).

### 1 000 joueurs à minuit et 100 duellistes (référence)

Tout va au bout, aucune erreur, 257 requêtes par seconde : **p50 4 ms, p95 13 ms, p99 35 ms, max 192 ms** sur
l'ensemble des 20 800 requêtes.

## Lecture honnête

- **La machine de test fausse la mesure à 2 000 joueurs.** Pendant le pic, elle est occupée à 100 % (relevé
  `vmstat`) : Postgres prend environ deux processeurs, le serveur un peu plus d'un demi, le générateur un tiers. Les
  latences de 0,5 à 1,5 s viennent de cette file d'attente : à 1 000 joueurs, sans saturation, tout reste sous
  40 ms au p99. Sur le serveur de glsc.fr, qui fait tourner d'autres jeux, les chiffres seront différents, sans
  doute meilleurs (pas de générateur), mais **ils n'ont pas été mesurés là-bas**.
- **Ce que le test a corrigé.** Le premier passage à 2 000 joueurs a donné 412 manches en échec (erreurs 500 : plus
  de connexion Postgres libre au bout de 5 s). Cause : le calcul de la rareté en direct joignait toutes les manches
  du jour à chaque réponse (20 ms en moyenne sous charge, 90 % du temps de Postgres). Désormais chaque réponse d'une
  manche classée porte son jour (`play_answers.live_day`, migration `010_live_rarity`, index partiel) : 0,3 ms.
  Le pool de connexions passe aussi de 10 à 20 (`DB_POOL_MAX`).
- **Limite connue.** Un seul process Node : au-delà d'environ 500 requêtes par seconde sur une machine comparable,
  les requêtes attendent. Les duels supposent aussi une seule instance (voir `DOD.md`).
- Le test ne mesure ni le site Next.js ni le proxy HTTPS : seulement l'API et le temps réel.

## Relancer

```bash
service postgresql start; redis-server --daemonize yes
pnpm -r build
# Pile de test : base dédiée VIDÉE, banque d'essai, profils factices.
node e2e/profiles-stub.mjs &
DATABASE_URL=postgres://…/stellar_load REDIS_URL=redis://localhost:6379/3 NODE_ENV=production LOG_LEVEL=warn \
  SESSION_SECRET=… PUBLIC_URL=http://localhost:8080 GUEST_SIGNUPS_PER_HOUR=100000 \
  PROFILES_URL=http://127.0.0.1:3399 BANK_DIR=<banque d'essai> BANK_AUTO_APPROVE_TEST=1 \
  node apps/server/dist/index.js &
node tools/load/run.mjs --players 2000 --ramp 10 --duelists 200
```

La banque d'essai se génère avec `npx tsx apps/server/src/bank/fixture-cli.ts <dossier> 300`.
