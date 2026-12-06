# STELLAR

Jeu quotidien de culture générale de [glsc.fr](https://glsc.fr), en ligne sur **https://stellar.glsc.fr**. Chaque
jour à minuit (heure de Paris), une nouvelle partie : trois manches de sept questions « Cite un… », 20 secondes
chacune. Plus ta réponse est rare parmi celles des joueurs du jour, plus ta fusée va loin. Une manche parfaite
rattrape Voyager 1.

> **Rien à gagner, rien à payer.** STELLAR est gratuit, sans publicité ni achat. Les crédits et les apparences de
> vaisseau sont 100 % virtuels : ils ne s'achètent pas, ne se vendent pas, ne s'échangent pas et n'ont aucune
> valeur. Aucun lot ni prix réel : ce n'est ni un jeu-concours ni une loterie.

## Stack

Next.js (App Router) · Tailwind · Fastify · Socket.IO · PostgreSQL · Redis · Docker Compose · nginx ou Caddy.

```
apps/web         Site Next.js (affiche, ne juge jamais une réponse, ne reçoit jamais la liste des réponses)
apps/server      API Fastify + temps réel : fait foi pour le chrono, le jugement des réponses et les scores
packages/shared  Règles pures et testées : normalisation, rareté, bonus, distance, recalcul, heure de Paris
infra/           nginx, Caddy, sauvegardes
deploy.sh        Déploiement VPS en une commande (retour arrière automatique)
docs/DOD.md      Definition of Done et audit du produit
docs/DEPLOIEMENT.md  Guide de mise en ligne sur glsc.fr
tools/           Hygiène du dépôt
```

La banque de questions vit dans un dépôt **privé** séparé (`gabinlsc/stellar-questions`) : ce dépôt-ci, public, ne
contient aucune réponse.

## Développement local

Prérequis : Node 22, pnpm 10, Docker (ou un Postgres 16 et un Redis 7 locaux).

```bash
cp .env.example .env
pnpm install
pnpm infra:up      # Postgres + Redis sur localhost
pnpm dev           # site :3000, serveur :3001
```

Vérifications :

```bash
pnpm ci                                   # format, lint typé, build, typecheck, tests
TEST_DATABASE_URL=postgres://… TEST_REDIS_URL=redis://… pnpm test   # + tests d'intégration (bases VIDÉES)
pnpm build && E2E_DATABASE_URL=… E2E_REDIS_URL=… pnpm e2e           # parcours réels, ordinateur et téléphone
bash tools/hygiene.sh                     # aucune mention interdite dans le dépôt
```

## Qualité

Chaque PR suit [`docs/DOD.md`](docs/DOD.md) : CI verte (audit des dépendances bloquant, lint typé, tests unitaires
et d'intégration contre un vrai Postgres et un vrai Redis avec seuils de couverture, build, images Docker, e2e
Playwright avec axe-core et zéro violation de CSP). Le document contient aussi l'audit honnête du produit, point par
point, avec sa preuve.

## Déploiement

Guide : [`docs/DEPLOIEMENT.md`](docs/DEPLOIEMENT.md). En résumé :

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/stellar/main/deploy.sh \
  | sudo DOMAIN=stellar.glsc.fr ACME_EMAIL=toi@exemple.fr bash
```

Idempotent : la même commande met à jour. Les secrets sont générés sur le serveur dans `/opt/stellar/.env` et
conservés. Intégré au nginx de la machine s'il occupe déjà 80/443 (un seul fichier ajouté, `nginx -t` avant
rechargement, changements annulés en cas d'erreur), Caddy sinon. Si la nouvelle version n'est pas en bonne santé,
la précédente est relancée automatiquement.

```bash
… | sudo bash -s -- status | logs | down | rollback
… | sudo bash -s -- backup | backups | restore /var/backups/stellar/stellar-AAAAMMJJ-HHMMSS.dump
… | sudo bash -s -- env ADMIN_PIDS=<profil> BACKUP_REMOTE=utilisateur@machine:/chemin
```
