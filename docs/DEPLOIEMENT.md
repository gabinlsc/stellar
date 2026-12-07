# Déployer STELLAR sur glsc.fr

Guide pas à pas, depuis **Git Bash** sur ton ordinateur jusqu’au jeu en ligne sur `https://stellar.glsc.fr`.
Compte une demi-heure la première fois, dont une bonne partie d’attente (DNS, construction des images).

> Crédits 100 % virtuels : il n’y a **aucun paiement** à configurer, ni maintenant ni plus tard. Aucun lot, aucun
> prix réel.

## Avant de commencer (une seule fois)

### 1. DNS

Chez ton registraire (là où `glsc.fr` est géré), ajoute :

| Type   | Nom       | Valeur                                                          |
| ------ | --------- | --------------------------------------------------------------- |
| `A`    | `stellar` | la même adresse IPv4 que `glsc.fr`                              |
| `AAAA` | `stellar` | la même adresse IPv6 que `glsc.fr`, **seulement** s’il en a une |

Pour connaître ces adresses et vérifier, dans Git Bash :

```bash
nslookup glsc.fr
nslookup stellar.glsc.fr   # doit répondre la même adresse (attendre quelques minutes, parfois une heure)
```

Ne passe à la suite que lorsque `stellar.glsc.fr` répond : le certificat HTTPS en a besoin.

### 2. Rendre le dépôt du jeu public

GitHub → `gabinlsc/stellar` → **Settings** → tout en bas, **Change repository visibility** → **Public**.
Le script de déploiement s’installe avec `curl` depuis `raw.githubusercontent.com`, ce qui exige un dépôt public.

La banque de questions, `gabinlsc/stellar-questions`, reste **privée pour toujours** : les réponses n’apparaissent
jamais dans le dépôt public.

### 3. Créer un jeton en lecture seule pour la banque

GitHub → photo de profil → **Settings** → **Developer settings** → **Personal access tokens** →
**Fine-grained tokens** → **Generate new token** :

- **Token name** : `stellar-questions lecture` ;
- **Expiration** : un an (note la date : à l’expiration, la banque n’est plus mise à jour, le jeu continue avec la
  dernière banque récupérée) ;
- **Repository access** : **Only select repositories** → `gabinlsc/stellar-questions` uniquement ;
- **Permissions** → **Repository permissions** → **Contents : Read-only** (rien d’autre) ;
- **Generate token**, puis copie-le (il commence par `github_pat_`). Il ne sera plus jamais affiché.

Ne le colle nulle part ailleurs que dans la commande de l’étape 5 (pas dans un fichier, pas dans un message).

## Premier déploiement

### 4. Se connecter au serveur

Dans Git Bash :

```bash
ssh root@glsc.fr
```

Tout ce qui suit se tape **sur le serveur** (l’invite affiche `root@…`).

### 5. Lancer le déploiement

Saisis d’abord le jeton sans qu’il s’affiche ni n’entre dans l’historique (colle-le, puis Entrée) :

```bash
read -rsp "Jeton GitHub (stellar-questions) : " QT; echo
```

Puis lance le déploiement (remplace l’adresse e-mail, utilisée seulement par Let’s Encrypt pour prévenir d’un
certificat qui expire) :

```bash
curl -fsSL https://raw.githubusercontent.com/gabinlsc/stellar/main/deploy.sh \
  | DOMAIN=stellar.glsc.fr ACME_EMAIL=ton.email@exemple.fr QUESTIONS_TOKEN="$QT" bash
unset QT
```

Le script, idempotent, fait tout seul :

1. installe Docker s’il manque ;
2. détecte le **nginx** déjà présent sur glsc.fr (il occupe les ports 80/443) et s’y **intègre** : un seul fichier
   `stellar-stellar.glsc.fr.conf`, un certificat Let’s Encrypt, **aucun autre site touché** (toute erreur de
   configuration est annulée avant de recharger nginx) ;
3. clone le jeu dans `/opt/stellar` et génère `/opt/stellar/.env` avec des secrets aléatoires ;
4. récupère la banque de questions avec le jeton ;
5. détecte les jeux de glsc.fr (réseau Docker `glsc-games_default`) : profils communs avec games.glsc.fr et
   résultats pour ses classements ;
6. construit et démarre les conteneurs, attend que le serveur soit en bonne santé ;
7. installe la sauvegarde quotidienne de la base (3 h 57, 14 jours gardés).

La première fois, la construction des images prend plusieurs minutes. La dernière ligne doit être
`Terminé → https://stellar.glsc.fr`, suivie des lignes sur la sauvegarde.

### 6. Vérifier

```bash
curl -fsS https://stellar.glsc.fr/api/health; echo
```

Réponse attendue : `{"status":"ok",…,"services":{"db":"up","redis":"up"}}`. Puis ouvre `https://stellar.glsc.fr`
dans ton navigateur.

Pour la suite, une variable évite de retaper l’adresse du script (à redéfinir à chaque connexion SSH) :

```bash
S=https://raw.githubusercontent.com/gabinlsc/stellar/main/deploy.sh
curl -fsSL $S | bash -s -- status   # état des conteneurs
curl -fsSL $S | bash -s -- logs     # journaux en direct (Ctrl+C pour quitter)
```

### 7. Te donner l’administration

L’administration (validation des lots, modération) est réservée aux profils glsc.fr listés dans `ADMIN_PIDS`.
Ton identifiant de profil (16 caractères hexadécimaux) se trouve dans le lien de partage de ta page de profil sur
games.glsc.fr : c’est la partie après `/j/` (`https://games.glsc.fr/j/<identifiant>/`).

```bash
curl -fsSL $S | bash -s -- env ADMIN_PIDS=<ton identifiant>
```

### 8. Valider la banque de questions

Ouvre `https://stellar.glsc.fr/admin` (connecté à ton profil glsc.fr). Les lots récupérés apparaissent **« en
attente »** : relis-les (question, réponses, anecdote, source, événement), exclus au besoin une question, puis
**valide** chaque lot. Tant qu’aucun lot n’est validé, il n’y a pas de partie : l’accueil l’explique. Sous 30 jours
de questions validées d’avance, l’admin affiche une alerte.

### 9. Copie des sauvegardes hors du serveur (recommandé)

Les sauvegardes restent sur le serveur tant que tu n’indiques pas de machine distante (accessible en SSH par clé
depuis le serveur) :

```bash
curl -fsSL $S | bash -s -- env BACKUP_REMOTE=utilisateur@machine:/chemin/stellar
curl -fsSL $S | bash -s -- backup    # sauvegarde immédiate, pour vérifier
curl -fsSL $S | bash -s -- backups   # liste
```

## Ensuite

| Besoin                                      | Commande (sur le serveur, après `S=…`)                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Mettre à jour le jeu (après une fusion)     | `curl -fsSL $S \| bash` (même commande qu’au premier déploiement, sans variables)                      |
| Récupérer un nouveau lot de questions       | `curl -fsSL $S \| bash -s -- bank`, puis valider le lot dans `/admin`                                  |
| Revenir à la version précédente             | `curl -fsSL $S \| bash -s -- rollback`                                                                 |
| Restaurer une sauvegarde                    | `curl -fsSL $S \| bash -s -- restore /var/backups/stellar/stellar-AAAAMMJJ-HHMMSS.dump`                |
| Changer un réglage (ex. journaux détaillés) | `curl -fsSL $S \| bash -s -- env LOG_LEVEL=debug`                                                      |
| Remplacer le jeton expiré                   | `read -rsp "Jeton : " QT; echo` puis `curl -fsSL $S \| bash -s -- env QUESTIONS_TOKEN="$QT"; unset QT` |
| Arrêter le jeu                              | `curl -fsSL $S \| bash -s -- down`                                                                     |

- **Retour arrière automatique** : si une mise à jour ne démarre pas en bonne santé en 2 minutes, le script relance
  tout seul la version précédente et le dit.
- **Nouveau lot de questions** : il s’écrit dans `gabinlsc/stellar-questions` (branche, PR, CI verte, fusion). Le
  serveur ne le prend qu’à la commande `bank` (ou au déploiement suivant), et il reste « en attente » jusqu’à ta
  validation.
- **Réglages possibles** (`env CLE=VALEUR`) : `ADMIN_PIDS`, `QUESTIONS_TOKEN`, `BACKUP_REMOTE`, `LOG_LEVEL`,
  `GUEST_SIGNUPS_PER_HOUR` (comptes sans profil par heure et par adresse, 20), `DB_POOL_MAX` (connexions Postgres,
  20 ; voir [`CHARGE.md`](CHARGE.md)).

## En cas de souci

- **`curl: (22) … 404`** au lancement : le dépôt `gabinlsc/stellar` est encore privé (étape 2).
- **« QUESTIONS_TOKEN absent »** ou **« Banque de questions injoignable »** : jeton manquant, expiré, ou sans accès
  à `stellar-questions`. Le jeu continue avec la dernière banque. Refaire l’étape 3 puis la ligne « Remplacer le
  jeton » ci-dessus, puis `bank`.
- **Échec du certificat** : le DNS ne pointe pas encore vers le serveur (étape 1). Attendre, vérifier avec
  `nslookup`, relancer le déploiement.
- **« La configuration nginx actuelle est déjà en erreur »** : un autre site de la machine casse déjà `nginx -t`.
  Le script n’a rien modifié ; corriger ce site d’abord (`nginx -t` dit lequel).
- **Le serveur n’est pas en bonne santé** : `curl -fsSL $S | bash -s -- logs` montre l’erreur (souvent une variable
  de configuration invalide : le serveur refuse de démarrer et l’écrit en clair).
- Toujours bloqué : `curl -fsSL $S | bash -s -- rollback` remet la version précédente.

## Ce qui a été répété avant le premier déploiement

Le 7 décembre 2026, `deploy.sh` a tourné en entier sur une machine Ubuntu 24.04 jouant le rôle du serveur, avec un
nginx qui servait déjà un autre site : premier déploiement (mode Caddy, puis mode nginx), site, API, temps réel
(WebSocket), en-têtes de sécurité et `/metrics` fermé vérifiés à travers nginx, autre site intact, banque réelle
importée « en attente » puis validée, 30 manches jouées, mise à jour avec données conservées, `env`, `backup`,
`restore`, retour arrière automatique sur une version volontairement cassée, puis `rollback`. Deux défauts trouvés
ainsi ont été corrigés (réglages `GUEST_SIGNUPS_PER_HOUR` et `DB_POOL_MAX` qui n’atteignaient pas le serveur ;
`ss` absent qui faussait la détection de nginx).

**Pas répété** : l’obtention du certificat par `certbot` (il faut le vrai DNS), la récupération de la banque avec le
jeton, le clonage depuis GitHub. Ce sont les points à surveiller au premier vrai déploiement.

## Une fois STELLAR en ligne

1. **Portfolio** : fusionner la PR qui ajoute STELLAR à glsc.fr (cartes, collecteur des classements, étude de cas,
   plan du site, sonde de statut). Pas avant : ses liens et la sonde pointeraient vers un site absent.
2. **Déploiement automatique (facultatif)** : STELLAR peut rejoindre le déploiement automatique du portfolio
   (webhook GitHub, liste autorisée de `glsc-deploy`, retour arrière automatique), comme les autres jeux. Ce n’est
   pas encore branché.
