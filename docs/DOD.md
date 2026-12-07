# Definition of Done — STELLAR

Deux niveaux :

1. **Chaque changement** (PR) coche la liste A avant d'être fusionné.
2. **Le produit** est évalué contre la liste B. Chaque point indique son état et la preuve qui le justifie.
   ✅ fait et vérifié · ⚠️ fait en partie ou pas encore vérifié en conditions réelles · ❌ pas fait.

Ce document reprend celui de CASINO et l'adapte à un jeu quotidien de culture générale : règles exactes, scores qui
se recalculent à l'identique, aucune réponse qui fuit avant l'heure.

## A. Pour chaque PR

- [ ] Branche `feature/…` → PR → CI verte → fusion (squash) → branche supprimée. Commits au nom de l'auteur, sans
      aucune trace d'outil tiers (branches, commits, PR, code, commentaires, noms de fichiers) : `tools/hygiene.sh`.
- [ ] La CI passe :
  - `pnpm audit --prod` : aucune vulnérabilité haute ou critique ;
  - format, lint typé, typecheck (e2e compris) ;
  - tests unitaires et d'intégration contre un vrai Postgres et un vrai Redis, seuils de couverture tenus
    (`packages/shared` ≥ 97 %) ;
  - build, build des images Docker, validation des fichiers compose, `nginx -t` des gabarits, shellcheck ;
  - e2e Chromium sur ordinateur et téléphone : aucune violation de CSP, aucune erreur JavaScript, aucune violation
    WCAG grave ou critique (axe-core), aucun défilement horizontal.
- [ ] **Règles** : normalisation des réponses, rareté, bonus, conversion en distance et recalcul vivent dans
      `@stellar/shared`, en fonctions pures testées. Le serveur fait foi, le client affiche. Le client n'envoie que
      du texte tapé et des choix, jamais un score ni un verdict.
- [ ] **Aucune fuite** : le client ne reçoit jamais une liste de réponses ; une question n'est servie que pendant sa
      manche ; les archives d'un jour n'ouvrent qu'après minuit ; la banque n'est chargée que côté serveur.
- [ ] **Déterminisme** : tout calcul de score se rejoue à l'identique à partir des réponses enregistrées
      (idempotent, indépendant de l'ordre et de l'heure de la machine).
- [ ] **Dates** : tout test qui dépend de la date tourne sur une date fixée ou sur au moins 400 jours simulés
      (jamais sur « aujourd'hui »), changements d'heure compris.
- [ ] Toute écriture concurrente est atomique ou verrouillée, et idempotente au rejeu (réponse perdue, panne, double
      clic, deux onglets).
- [ ] Une nouvelle donnée personnelle a une base légale, une durée de conservation, et figure dans l'export, la
      suppression et `/confidentialite`.
- [ ] Le changement visible est vérifié dans un vrai navigateur (ordinateur et téléphone), clavier compris.
- [ ] README, `/comment-jouer` et ce document sont à jour. Ce qui n'a pas pu être vérifié est écrit comme tel.

## B. Le produit

État au 6 décembre 2026 (phase 4 : rareté et score).

### Cadre légal

| Point                                                                                         | État | Preuve                                                                                                    |
| --------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------- |
| « Aucun lot, aucun prix réel, crédits sans valeur, ni jeu-concours ni loterie » écrit partout | ✅   | accueil, pied de chaque page, `/comment-jouer`, `/cgu`, `/mentions-legales` (`e2e/smoke.spec.ts`)         |
| Pages `/confidentialite`, `/mentions-legales`, `/cgu`                                         | ✅   | `e2e/smoke.spec.ts` (ordinateur, téléphone, axe)                                                          |
| Ouvert à tous, aucune donnée d'identité, aucun cookie non indispensable                       | ✅   | schéma `users` (pseudo et identifiant de profil seulement), cookie `stellar_sid` seul, `/confidentialite` |

### Comptes et profils glsc.fr

| Point                                                                                 | État | Preuve                                                                                                                                            |
| ------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| On joue sans compte : compte lié à l'appareil (cookie httpOnly, SameSite=Lax)         | ✅   | `account.integration.test.ts`, `e2e/shell.spec.ts`                                                                                                |
| Profil glsc.fr confirmé par `POST /identify`, cookie `glsc_sid` jamais interprété ici | ✅   | `glsc/profiles.ts` (copié du casino), `profiles.test.ts`, `account.integration.test.ts`, e2e avec un service de profils factice                   |
| Connexion : le compte de l'appareil devient le profil, ou y est fusionné              | ✅   | `account.integration.test.ts` (adoption, fusion puis suppression du compte d'appareil, six onglets simultanés → un seul compte, service en panne) |
| Pseudos filtrés (insultes, pseudos réservés à un profil)                              | ✅   | `names.test.ts`, `account.integration.test.ts`, `e2e/shell.spec.ts`                                                                               |
| Administration réservée à `ADMIN_PIDS`                                                | ✅   | `env.test.ts` (liste vérifiée), `account.integration.test.ts` (anonyme 401, appareil et autre profil 403, administrateur 200)                     |
| Défense CSRF (Origin) et limite de création de comptes par IP                         | ✅   | `account.integration.test.ts`                                                                                                                     |

### Jeu, banque de questions, rareté, social

| Point                                                                                                      | État | Preuve                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| Manche jouable de bout en bout (3 × 7, 20 s, une partie classée par manche)                                | ✅   | `game.integration.test.ts`, `e2e/play.spec.ts` (ordinateur, téléphone, axe, reprise après rechargement)                          |
| Chrono mesuré par le serveur, marge réseau 600 ms, pause pendant la vérification                           | ✅   | `round.test.ts`, `game.integration.test.ts` (horloge simulée : 17,5 s, 20,4 s accepté, 20,601 s refusé)                          |
| Tolérance : fautes, accents, casse, pluriels, articles, nom de famille seul                                | ✅   | `answers.test.ts` (propriétés fast-check contre une distance naïve)                                                              |
| Partie du jour identique pour tous, aucune question avant 365 jours, thèmes variés                         | ✅   | `schedule.test.ts` (420 jours simulés, 9 000 questions, 110 thèmes)                                                              |
| Minuit : délai de grâce de 3 min, puis questions restantes sans réponse                                    | ✅   | `game.integration.test.ts`                                                                                                       |
| Aucune réponse envoyée au navigateur                                                                       | ✅   | `game.integration.test.ts`, `e2e/play.spec.ts` (aucun libellé de réponse dans la page ni dans l'API)                             |
| Banque privée validée (schéma zod, ≥ 30 réponses, doublons, anecdote sans réponse rare), import idempotent | ✅   | `bank.test.ts`, `game.integration.test.ts` (import, retraits, fichiers refusés), CI de `stellar-questions`                       |
| Banque : 233 questions (lots 001 à 003, les 122 thèmes) sur ~10 000 visées                                 | ❌   | `stellar-questions/lots/` : environ 11 jours de jeu. Écrites et vérifiées à la main, lot par lot ; l'objectif de 10 000 est loin |
| Administration : lots validés d'un coup, question écartée, alerte sous 30 jours de stock                   | ✅   | `moderation.integration.test.ts`, `e2e/admin.spec.ts`                                                                            |
| Modération des réponses inconnues et « Je conteste » (10 par jour), crédit du jour et de la veille         | ✅   | `moderation.integration.test.ts`, `e2e/admin.spec.ts`                                                                            |
| Rareté : estimation de départ mêlée aux vraies réponses (30 joueurs fictifs), 6 niveaux + palier caché     | ✅   | `scoring.test.ts`, `scoring.integration.test.ts`                                                                                 |
| Bonus série, dernière seconde, sans-faute, chasseur de raretés (valeurs d'Abyssion)                        | ✅   | `scoring.test.ts`                                                                                                                |
| Événements spatiaux (vrai/faux, QCM, 10 s serveur), bonus de distance, bonne réponse jamais envoyée        | ✅   | `scoring.integration.test.ts`, `game.integration.test.ts`, `e2e/play.spec.ts`                                                    |
| Distance : correspondance fixe, strictement croissante, zones jusqu'à Voyager 1 (25 milliards de km)       | ✅   | `scoring.test.ts` (12 000 scores, chaque zone, manche parfaite = Voyager 1)                                                      |
| Recalcul de la nuit déterministe et idempotent, manches abandonnées closes, rejoué après modération        | ✅   | `scoring.test.ts` (ordre indifférent), `scoring.integration.test.ts` (deux passages identiques, journée corrigée)                |
| `results.jsonl` : une ligne par profil et par jour, jamais pour un compte d'appareil, via la boîte d'envoi | ✅   | `scoring.integration.test.ts`, `results.integration.test.ts`                                                                     |
| Classements jour, semaine, mois (profils glsc.fr), top 50 + ma ligne, estimation signalée                  | ✅   | `social.integration.test.ts`, `e2e/social.spec.ts`                                                                               |
| Saisons mensuelles (podium des mois passés)                                                                | ✅   | `social.integration.test.ts`                                                                                                     |
| Ligues privées : code de 6 caractères, filtre d'insultes, départ du créateur, suppression du compte        | ✅   | `social.integration.test.ts`, `e2e/social.spec.ts`                                                                               |
| Quêtes du jour (identiques pour tous), succès, crédits virtuels crédités une seule fois                    | ✅   | `progress.test.ts`, `social.integration.test.ts` (appels concurrents)                                                            |
| Hangar : vaisseaux, coffres, équipement, jamais sous zéro crédit ; collection de fiches sourcées           | ✅   | `social.integration.test.ts`, `e2e/social.spec.ts`                                                                               |
| Grille de partage en émojis                                                                                | ✅   | `progress.test.ts`, `e2e/play.spec.ts`                                                                                           |
| Duels 1 contre 1 (profils glsc.fr) : défi par lien ou adversaire au hasard, manche du jour en même temps   | ✅   | `duels.integration.test.ts`, `e2e/duel.spec.ts` (deux navigateurs, ordinateur et téléphone, axe)                                 |
| Duel : rare et rapide rapporte plus ; réponses et score de l'adversaire cachés jusqu'au dévoilement        | ✅   | `duel.test.ts`, `duels.integration.test.ts`                                                                                      |
| Duel robuste aux déconnexions : reprise au rechargement, partie menée à terme sans personne, abandon       | ✅   | `duels.integration.test.ts` (horloge simulée, filet `tick`), `e2e/duel.spec.ts`                                                  |
| Temps réel : session du jeu obligatoire, origine vérifiée, aucune action de jeu par le WebSocket           | ✅   | `duels.integration.test.ts` (connexions refusées, présence, vues poussées)                                                       |
| Archives publiques après minuit : questions, anecdotes, réponses les plus données (jamais les rares)       | ✅   | `archives.integration.test.ts`, `e2e/archives.spec.ts`                                                                           |
| Manche des archives rejouée hors classement : sans heure limite, sans crédits ni effet sur la journée      | ✅   | `archives.integration.test.ts`, `e2e/archives.spec.ts`                                                                           |
| Mode sans fin : questions déjà parues, trois vies, record personnel, chrono du serveur                     | ✅   | `archives.integration.test.ts`, `e2e/archives.spec.ts`                                                                           |
| PWA installable : manifeste, icônes (dont maskable), service worker, page hors ligne, API jamais en cache  | ✅   | `e2e/archives.spec.ts` (manifeste, icônes, enregistrement du service worker)                                                     |
| PR du portfolio (cartes, collecteur, étude de cas, sitemap, sonde de statut)                               | ⏳   | préparée, à fusionner une fois STELLAR en ligne                                                                                  |

### Fiabilité et exploitation

| Point                                                                    | État | Preuve                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------ | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Santé `/api/health`, métriques Prometheus privées                        | ✅   | `app.test.ts`, `db.integration.test.ts`, `e2e/smoke.spec.ts`                                                                                                                                                                                                                                                                                                                                                                         |
| Migrations sous verrou, rejouables, annulées en cas d'erreur             | ✅   | `db.integration.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                             |
| Minuit à l'heure de Paris, changements d'heure compris                   | ✅   | `time.test.ts` : 1 200 jours simulés, 4 jours de 23 h et 3 jours de 25 h, minuit exact des jours de changement d'heure                                                                                                                                                                                                                                                                                                               |
| results.jsonl : une seule fois, même après un arrêt brutal ; suppression | ✅   | `results.integration.test.ts` (transaction annulée, arrêt entre écriture et confirmation, ligne coupée, suppression de compte)                                                                                                                                                                                                                                                                                                       |
| Déploiement en une commande, idempotent, retour arrière automatique      | ⚠️   | Répété le 7 décembre 2026 sur un hôte Ubuntu 24.04 simulé : premier déploiement en mode Caddy puis en mode nginx de l'hôte (autre site intact), mise à jour (données gardées), `env`, retour arrière automatique sur une version cassée, `rollback`. Non exercés : `certbot` (certificat auto-signé posé à la place), la récupération de la banque par jeton, le clonage depuis GitHub (dépôt local). Pas encore de déploiement réel |
| Sauvegardes quotidiennes vérifiées, restauration, copie hors serveur     | ⚠️   | Sur l'hôte simulé : `backup` puis `restore` (60 manches supprimées puis retrouvées), tâche cron installée. Copie hors serveur (`BACKUP_REMOTE`) non testée                                                                                                                                                                                                                                                                           |
| Test de charge : 2 000 joueurs à minuit et 200 duellistes, zéro erreur   | ⚠️   | `docs/CHARGE.md` : p50 199 ms, p95 631 ms, p99 1,07 s, machine de test saturée (tout sur 4 processeurs) ; à 1 000 joueurs p99 35 ms. Pas mesuré sur le serveur réel                                                                                                                                                                                                                                                                  |
| Premier déploiement réel                                                 | ❌   |                                                                                                                                                                                                                                                                                                                                                                                                                                      |

### Sécurité

| Point                                | État | Preuve                                                      |
| ------------------------------------ | ---- | ----------------------------------------------------------- |
| CSP stricte et en-têtes de sécurité  | ✅   | `next.config.ts`, e2e : zéro violation                      |
| Dépendances sans vulnérabilité haute | ✅   | `pnpm audit` bloquant en CI                                 |
| Aucun secret dans le dépôt           | ✅   | `.env` généré sur le serveur                                |
| Limites de débit                     | ✅   | limite globale par IP ou joueur, création de comptes par IP |

### Qualité, accessibilité, appareils

| Point                                                                   | État | Preuve                                             |
| ----------------------------------------------------------------------- | ---- | -------------------------------------------------- |
| TypeScript strict, ESLint typé, Prettier                                | ✅   | CI                                                 |
| Tests d'intégration contre vrai Postgres et Redis, seuils de couverture | ✅   | CI (shared ≥ 97 % des instructions, server ≥ 90 %) |
| E2E ordinateur et téléphone, axe-core, CSP, clavier                     | ✅   | `e2e/smoke.spec.ts`, `e2e/shell.spec.ts`           |
| Téléphone : aucun défilement horizontal                                 | ✅   | `expectNoHorizontalScroll` dans chaque e2e         |

### Données personnelles (RGPD)

| Point                                   | État | Preuve                                                                                                              |
| --------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------- |
| Export JSON, suppression du compte      | ✅   | `account.integration.test.ts`, `e2e/shell.spec.ts` (téléchargement réel, suppression confirmée par le pseudo)       |
| Conservation limitée, purge automatique | ✅   | purge horaire : sessions expirées, comptes d'appareil inaccessibles depuis 45 jours (`account.integration.test.ts`) |

## C. Limites connues (dites franchement)

- **Palier caché « Signal Wow! »** : il faut une rareté estimée sous un millionième, sur une question jouée par au
  moins 20 joueurs. En pratique, c'est une réponse juste que personne d'autre n'a donnée ce jour-là et que les
  auteurs n'avaient pas prévue (ajoutée par la modération). Un vrai « 1 sur 1 million » mesuré exigerait un million
  de joueurs sur la même question.
- **Correction après coup** : la modération recorrige le classement de la veille, mais la ligne de `results.jsonl`
  déjà envoyée pour ce jour n'est pas réécrite (le fichier n'est qu'ajouté, jamais modifié).
- **Distances** : les distances des zones sont des moyennes arrondies depuis la Terre (les planètes s'éloignent et
  se rapprochent au fil de l'année). Elles sont fixées une fois pour toutes, pour que les scores restent comparables.
- **Événements** : 174 des 233 questions de la banque ont un événement (vrai/faux, QCM). Sans événement sur la
  question, aucun ne survient.
- **Fusion d'un compte d'appareil dans un profil** : crédits, vaisseaux, succès et fiches sont fusionnés ; ce chemin
  n'est couvert que par les tests de fusion des parties, pas par un test dédié à la progression.
- **Couverture** : règles pures (`packages/shared`) à 100 % des lignes ; serveur à 95,9 % des instructions et 86,9 %
  des branches (seuils CI : 90 % et 80 %). Quelques chemins d'erreur (panne de base pendant une minuterie de duel)
  ne sont pas couverts.
- **Duels sur un seul serveur** : le temps réel suppose une seule instance du serveur de jeu (pas d'adaptateur
  Redis pour Socket.IO). Le déroulé lui-même ne dépend que de Postgres : une seconde instance ne fausserait aucun
  duel, mais ses pilotes ne seraient prévenus qu'au rechargement ou à la fin du compte à rebours affiché.
- **Mode sans fin** : la rareté y est l'estimation de départ de la banque, pas celle des joueurs du jour d'origine.
  Le record est personnel, sans classement. Le service worker ne garde que les fichiers statiques : sans réseau, on
  ne peut pas jouer (le chrono et les réponses sont vérifiés par le serveur).
- **Duel sur une manche déjà jouée** : la manche du duel est tirée au hasard parmi les trois du jour ; un pilote
  peut donc la connaître. Les deux pilotes sont logés à la même enseigne s'ils ont tous deux joué leur journée.
- **Pas encore en ligne.** Rien n'a encore été exécuté sur le VPS : certificat Let's Encrypt, nginx de glsc.fr et
  service de profils réel ne seront vérifiés qu'au premier déploiement.
- **Protection de la branche `main`** : le forfait GitHub gratuit ne permet pas de protéger une branche d'un dépôt
  privé. `gabinlsc/stellar` sera protégé une fois public ; `gabinlsc/stellar-questions`, privé pour toujours, ne
  peut pas l'être : le flux branche → PR → CI verte → squash y est tenu par discipline, sans garde-fou technique.
