#!/usr/bin/env bash
# Restaure une sauvegarde : deploy.sh restore /var/backups/stellar/stellar-AAAAMMJJ-HHMMSS.dump
# Le serveur de jeu est arrêté, la base remplacée, Redis vidé (temps réel et compteurs seulement) ; au redémarrage,
# les manches restées ouvertes sont reprises (terminées ou remboursées) depuis la base restaurée. Une sauvegarde de sécurité de l'état actuel est faite avant d'écraser.
set -euo pipefail
INSTALL_DIR="${INSTALL_DIR:-/opt/stellar}"
COMPOSE=(docker compose --project-directory "$INSTALL_DIR")
dump="${1:?usage : restore <fichier .dump>}"
[ -s "$dump" ] || { echo "[stellar] ERREUR : fichier introuvable ou vide : $dump" >&2; exit 1; }
"${COMPOSE[@]}" exec -T postgres pg_restore --list <"$dump" >/dev/null || {
  echo "[stellar] ERREUR : $dump n'est pas une sauvegarde valide." >&2
  exit 1
}

echo "[stellar] sauvegarde de sécurité de l'état actuel…"
bash "$(dirname "$0")/backup.sh"

echo "[stellar] arrêt du serveur de jeu…"
"${COMPOSE[@]}" stop server
echo "[stellar] restauration de $dump…"
# shellcheck disable=SC2016 # variables développées dans le conteneur
"${COMPOSE[@]}" exec -T postgres sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction' <"$dump"
echo "[stellar] remise à zéro de Redis (temps réel)…"
# shellcheck disable=SC2016
"${COMPOSE[@]}" exec -T redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning FLUSHALL' >/dev/null
"${COMPOSE[@]}" start server
echo "[stellar] restauration terminée."
