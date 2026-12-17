#!/usr/bin/env bash
# Regenerates test/fixtures from real test runners, so the parser is tested on what tools
# actually write, not on hand-written XML. Each runner runs twice: "base" (no bug) and
# "head" (BUG=1 introduces a rounding regression). Flaky tests fail on their first attempt.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/fixtures-src"
OUT="$ROOT/test/fixtures"
PY="${PYTHON:-python3}"
mkdir -p "$OUT"/{pytest,jest,go,surefire}

for run in base head; do
  bug=0; [ "$run" = head ] && bug=1
  flake="$(mktemp -d)"

  (cd "$SRC/python" && BUG=$bug FLAKE_DIR="$flake" "$PY" -m pytest -q -p no:cacheprovider --reruns 2 \
     --junitxml="$OUT/pytest/$run.xml" -o junit_family=xunit2 >/dev/null || true)

  (cd "$SRC/jest" && BUG=$bug FLAKE_DIR="$flake" JEST_JUNIT_OUTPUT_DIR="$OUT/jest" JEST_JUNIT_OUTPUT_NAME="$run.xml" \
     JEST_JUNIT_CLASSNAME="{classname}" JEST_JUNIT_TITLE="{title}" JEST_JUNIT_ADD_FILE_ATTRIBUTE=true \
     npx --yes jest@29 --ci --reporters=default --reporters=jest-junit >/dev/null 2>&1 || true)

  (cd "$SRC/go" && BUG=$bug "${GOTESTSUM:-gotestsum}" --junitfile "$OUT/go/$run.xml" --format dots -- ./... >/dev/null 2>&1 || true)

  (cd "$SRC/java" && BUG=$bug FLAKE_DIR="$flake" mvn -q -B test >/dev/null 2>&1 || true
   cp "$SRC/java/target/surefire-reports/TEST-shop.CartTest.xml" "$OUT/surefire/$run.xml")
  rm -rf "$flake"
done
# Keep machine details out of committed fixtures: JVM properties, local paths, host names.
for f in "$OUT"/*/*.xml; do
  perl -0pi -e 's/\s*<properties>.*?<\/properties>//s; s/hostname="[^"]*"/hostname="localhost"/g' "$f"
  sed -i "s#$SRC/#/build/repo/#g; s#$HOME/#/home/runner/#g" "$f"
done
echo "fixtures written to $OUT"
