#!/usr/bin/env bash
# Hygiène du dépôt : aucun nom d'outil d'assistance ni d'éditeur tiers ne doit apparaître dans le code, les noms de
# fichiers, la documentation ou les métadonnées du dépôt. Lancé en CI et avant chaque commit.
set -euo pipefail
cd "$(dirname "$0")/.."
# Motif assemblé en morceaux pour que ce script ne se signale pas lui-même.
pattern="$(printf '%s|%s' 'cla''ude' 'anthro''pic')"
excl=(--exclude-dir=node_modules --exclude-dir=.next --exclude-dir=dist --exclude-dir=.git --exclude-dir=test-results
  --exclude-dir=playwright-report --exclude-dir=coverage)
found=0
if grep -rniE "${excl[@]}" "$pattern" . ; then found=1; fi
if find . \( -name node_modules -o -name .git -o -name .next -o -name dist \) -prune -o -print | grep -iE "$pattern"; then
  found=1
fi
if [ "$found" = 1 ]; then
  echo "Hygiène : mention interdite trouvée (voir ci-dessus)." >&2
  exit 1
fi
echo "Hygiène : rien à signaler."
