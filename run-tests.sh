#!/bin/bash

# Runs the fast checks for the whole application (the pre-commit hook calls it):
#   type checks, Jest unit tests, the parity harness's own tests, and the database tests
#   (pgTAP) when the local Supabase stack is running.
# The API parity suite and the browser tests take longer and reset the local database, so they
# are separate: `npm run parity:check`, and `npm run parity:serve` + `npm run test:e2e`.

echo "🚀 Starting test runner..."
echo "=================================="

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

OVERALL_SUCCESS=true

run_step() {
    local name="$1"
    shift
    echo ""
    echo "▶ $name"
    if "$@"; then
        echo -e "${GREEN}✅ $name passed${NC}"
    else
        echo -e "${RED}❌ $name failed${NC}"
        OVERALL_SUCCESS=false
    fi
}

run_step "TypeScript (app)" npx tsc --noEmit
run_step "TypeScript (scripts)" npm run --silent parity:typecheck
run_step "Jest unit tests" npm run --silent test:run
run_step "Parity harness unit tests" npm run --silent parity:test
run_step "CI script tests" npm run --silent ci:test

echo ""
if command -v supabase >/dev/null 2>&1 && supabase status >/dev/null 2>&1; then
    run_step "Database tests (pgTAP)" supabase test db
else
    echo -e "${YELLOW}⚠️  Local Supabase is not running: skipped the database tests (start it with \`supabase start\`)${NC}"
fi

echo ""
if [ -x node_modules/.bin/eslint ]; then
    run_step "ESLint" npm run --silent lint
else
    echo -e "${YELLOW}⚠️  ESLint is not installed: skipped lint${NC}"
fi

echo ""
echo "=================================="
if [ "$OVERALL_SUCCESS" = true ]; then
    echo -e "${GREEN}🎉 All checks passed${NC}"
    exit 0
else
    echo -e "${RED}💥 Some checks failed${NC}"
    exit 1
fi
