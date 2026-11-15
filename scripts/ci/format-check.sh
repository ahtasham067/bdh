#!/usr/bin/env bash
# CI formatting check (docs/CI.md, "Formatting"): Prettier on the files a change adds or edits, compared
# with the base given as the first argument (a pull request's base branch, or the commit a push to main
# started from). Files nobody touched are left as they are: the code base predates Prettier, so a file is
# formatted the first time a change edits it (`npx prettier --write <file>`).
#   bash scripts/ci/format-check.sh origin/main
set -euo pipefail

base="${1:-}"
if [ -z "$base" ] || [[ "$base" =~ ^0+$ ]] || ! git rev-parse --verify --quiet "${base}^{commit}" > /dev/null; then
  echo "No base commit to compare with (a new branch, or a shallow clone): nothing to check."
  exit 0
fi

mapfile -t files < <(git diff --name-only --diff-filter=ACMR "${base}...HEAD" -- \
  '*.ts' '*.tsx' '*.js' '*.mjs' '*.cjs' '*.css' '*.json' '*.yml' '*.yaml' '*.md')

if [ "${#files[@]}" -eq 0 ]; then
  echo "No formattable files changed."
  exit 0
fi

echo "Checking ${#files[@]} changed file(s) with Prettier:"
printf '  %s\n' "${files[@]}"
# .prettierignore leaves out generated files, the golden master and the SQL.
if ! npx prettier --check --ignore-unknown "${files[@]}"; then
  echo "::error::Some changed files are not formatted. Run: npx prettier --write <files above>"
  exit 1
fi
