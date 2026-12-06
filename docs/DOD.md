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

État au 6 décembre 2026 (phase 1 : fondations).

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

| Point                                                                              | État | Preuve                                                                                                  |
| ---------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------- |
| Manche jouable de bout en bout (3 × 7, 20 s, une partie classée par manche)        | ✅   | `game.integration.test.ts`, `e2e/play.spec.ts` (ordinateur, téléphone, axe, reprise après rechargement) |
| Chrono mesuré par le serveur, marge réseau 600 ms, pause pendant la vérification   | ✅   | `round.test.ts`, `game.integration.test.ts` (horloge simulée : 17,5 s, 20,4 s accepté, 20,601 s refusé) |
| Tolérance : fautes, accents, casse, pluriels, articles, nom de famille seul        | ✅   | `answers.test.ts` (propriétés fast-check contre une distance naïve)                                     |
| Partie du jour identique pour tous, aucune question avant 365 jours, thèmes variés | ✅   | `schedule.test.ts` (420 jours simulés, 9 000 questions, 110 thèmes)                                     |
| Minuit : délai de grâce de 3 min, puis questions restantes sans réponse            | ✅   | `game.integration.test.ts`                                                                              |
| Aucune réponse envoyée au navigateur                                               | ✅   | `game.integration.test.ts`, `e2e/play.spec.ts` (aucun libellé de réponse dans la page ni dans l'API)    |
| Banque de questions, admin, modération                                             | ❌   | phase 3                                                                                                 |
| Rareté, recalcul nocturne, bonus, distance                                         | ❌   | phase 4                                                                                                 |
| Classements, ligues, quêtes, collection                                            | ❌   | phase 5                                                                                                 |
| Duels en temps réel                                                                | ❌   | phase 6                                                                                                 |
| Archives, mode sans fin, PWA, portfolio                                            | ❌   | phase 7                                                                                                 |

### Fiabilité et exploitation

| Point                                                                    | État | Preuve                                                                                                                         |
| ------------------------------------------------------------------------ | ---- | ------------------------------------------------------------------------------------------------------------------------------ |
| Santé `/api/health`, métriques Prometheus privées                        | ✅   | `app.test.ts`, `db.integration.test.ts`, `e2e/smoke.spec.ts`                                                                   |
| Migrations sous verrou, rejouables, annulées en cas d'erreur             | ✅   | `db.integration.test.ts`                                                                                                       |
| Minuit à l'heure de Paris, changements d'heure compris                   | ✅   | `time.test.ts` : 1 200 jours simulés, 4 jours de 23 h et 3 jours de 25 h, minuit exact des jours de changement d'heure         |
| results.jsonl : une seule fois, même après un arrêt brutal ; suppression | ✅   | `results.integration.test.ts` (transaction annulée, arrêt entre écriture et confirmation, ligne coupée, suppression de compte) |
| Déploiement en une commande, idempotent, retour arrière automatique      | ⚠️   | `deploy.sh` adapté du casino ; syntaxe et shellcheck en CI. Pas encore exécuté sur un hôte (ni simulé, ni réel)                |
| Sauvegardes quotidiennes vérifiées, restauration, copie hors serveur     | ⚠️   | scripts repris du casino (testés là-bas sur un hôte simulé) ; pas encore exécutés pour STELLAR                                 |
| Premier déploiement réel                                                 | ❌   |                                                                                                                                |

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

- **Pas encore en ligne.** Rien n'a encore été exécuté sur le VPS : certificat Let's Encrypt, nginx de glsc.fr et
  service de profils réel ne seront vérifiés qu'au premier déploiement.
- **Protection de la branche `main`** : le forfait GitHub gratuit ne permet pas de protéger une branche d'un dépôt
  privé. `gabinlsc/stellar` sera protégé une fois public ; `gabinlsc/stellar-questions`, privé pour toujours, ne
  peut pas l'être : le flux branche → PR → CI verte → squash y est tenu par discipline, sans garde-fou technique.
