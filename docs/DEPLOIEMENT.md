# Déployer STELLAR sur glsc.fr

> Ce guide est complété au fil du projet ; sa version finale, pas à pas depuis Git Bash, arrive avec le premier
> déploiement. Les grandes étapes restent celles-ci.

1. **DNS** : enregistrement **A** `stellar` vers la même IP que `glsc.fr` (et **AAAA** si `glsc.fr` en a un).
2. **Dépôt public** : `gabinlsc/stellar` passe en public (le script s'installe par `curl` depuis
   `raw.githubusercontent.com`). La banque de questions, elle, reste **privée pour toujours**.
3. **Jeton en lecture seule** pour `gabinlsc/stellar-questions` (GitHub fine-grained, Contents : Read-only, limité à
   ce dépôt), rangé dans `/opt/stellar/.env` sous `QUESTIONS_TOKEN`.
4. **Déploiement** :

   ```bash
   curl -fsSL https://raw.githubusercontent.com/gabinlsc/stellar/main/deploy.sh \
     | DOMAIN=stellar.glsc.fr ACME_EMAIL=ton.email@exemple.fr bash
   ```

5. **Administration** : `… | bash -s -- env ADMIN_PIDS=<identifiant de ton profil glsc.fr>`.
6. **Nouveau lot de questions** : une fois poussé sur `main` de `gabinlsc/stellar-questions` (CI verte), le serveur
   le récupère au prochain déploiement, ou tout de suite avec `… | bash -s -- bank`. Il apparaît « en attente » dans
   `/admin` : le relire puis le valider. Sous 30 jours de questions validées, l'admin affiche une alerte.
