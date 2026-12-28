# W8: the local Supabase stack's ports outside Linux's ephemeral range

## Why

`supabase/config.toml` puts the local stack on 56420–56429 (API 56421, database 56422). Linux hands out
32768–60999 as the local ports of outgoing connections (`net.ipv4.ip_local_port_range`), so an image pull or a
download can hold one of them when `supabase start` binds it: "failed to bind host port 0.0.0.0:56422/tcp:
address already in use". The CI jobs reserve 56420–56429 first (`sysctl net.ipv4.ip_local_reserved_ports`,
since `fe9cfb8`), but a reservation can't take back a port a socket already holds. W7's full end-to-end run
failed that way once, after the reserve step (`docs/plans/app-decisions-in-spec.md`, "After the repositories
went public"). Below 32768 the kernel never picks a port for an outgoing connection, so nothing can take one
first, on a runner or on a developer's computer.

## Change

1. **`supabase/config.toml`**: the same last digit, 2 instead of 5: shadow database 26420, API 26421, database
   26422, Studio 26423, local mail 26424, analytics 26427, pooler 26429. `edge_runtime.inspector_port` (8183)
   is below the range already and stays. 26420–26429 are unassigned by IANA, free on this computer (beside the
   other local stacks' 5433, 5442, 54322–54327, 55421, 56321, 57321–57325) and on a hosted runner, and below
   the ephemeral ranges of macOS and Windows (49152–65535) too.
2. **CI** (`ci.yml` database and smoke jobs, `e2e.yml`): the three "Reserve the Supabase ports" steps and their
   comments go: outside the range, the reservation does nothing.
3. **A guard**, `scripts/ci/supabase-ports.test.ts` (run by `npm run ci:test`, so in `./run-tests.sh` and in
   CI's "Typecheck, lint, unit tests, build"): every port set in `supabase/config.toml` (a `port` or
   `*_port` key, comments ignored) is from 1024 to 32767 and unique, and `.env.example`'s `SUPABASE_URL` uses
   the `[api]` port. A port moved back into the range fails the test, not a CI run now and then.
4. **Docs** naming the ports: `.env.example` (`SUPABASE_URL`), `CLAUDE.md`, `SETUP.md` (the ports, the
   `.env.local` row, the `psql` row, "Port already allocated"), `docs/CI.md` ("Supabase's ports": why the
   ports are below 32768 and what the guard checks), `docs/PRODUCTION_DEPLOYMENT_GUIDE.md`,
   `scripts/parity/README.md`. `docs/plans/` keeps its history.

Production is not touched: the ports are the local stack's only. No migration, no environment variable.

**For a developer's computer:** `supabase stop`, then `supabase start` (the data stays in its Docker volumes);
a `.env.local` that names `http://127.0.0.1:56421` changes to `26421`. The test stack (`npm run parity:serve`)
takes the address from `supabase status`, so it needs nothing. Stated in the pull request; the owner's own
`.env.local` is not edited here.

## Tests

- `npm run ci:test` with the guard; the guard fails on a copy of the config with a port moved to 56421 (tried
  on a scratch copy through an environment variable naming the file, or by asserting on the parser directly).
- Locally: `supabase stop`, `supabase start`: the stack listens on 26421 and 26422, nothing on 5642x.
- `./run-tests.sh` (TypeScript, Jest, parity harness, CI scripts, pgTAP, ESLint), `npm run build`,
  `supabase db lint --level error`.
- The test stack on the new ports: `PARITY_NEXT_PORT=3100 npm run parity:serve`, then the app's
  `npm run e2e:api` and `npm run push:check`, and the website's Playwright smoke tests.
- CI with the `run-e2e` label: the full suite on a runner, then the Deploy watched to the end.
- Every 5642x outside `docs/plans/` gone: `git grep -n '5642[0-9]' -- . ':!docs/plans'` prints nothing.

## Plan review (28 December 2026)

An independent read-only review confirmed the cause: the failed job (161633557131) reserved the ports at
09:31:34 and failed at 09:32:35 on 56422, so a socket from before the reservation held it. The hosted runner
image leaves `ip_local_port_range` at 32768–60999. The review read the Supabase CLI's source: it binds only
the API and the database here (and Studio, local mail, analytics and the pooler when enabled), and derives no
other host ports. 26420–26429 are unassigned (IANA 26265–26485), free on this computer and below Kubernetes'
NodePort range. The reference list was complete. No blocker. What changes:

1. **The guard must not pass on nothing**: it asserts the eight keys this config sets (`api.port`, `db.port`,
   `db.shadow_port`, `db.pooler.port`, `studio.port`, `local_smtp.port`, `analytics.port`,
   `edge_runtime.inspector_port`), and its negative case stays in the suite as a test of the parser on a TOML
   string (with 40000, not an old port, so the grep below stays empty).
2. **The reserve steps become one assertion**: the image could one day widen the range (1024–65535 is a common
   tuning). Each of the three jobs checks, after checkout, that the runner's range starts above the highest
   port of `config.toml`, and fails with an annotation otherwise.
3. Smaller: only the sections whose ports bind on this computer are read (`[auth.email.smtp]`'s `port` names a
   remote server); the commented `smtp_port` and `pop3_port` become 26425 and 26426; the pull request names
   `npm run admin:create` and database tools among what reads the old address; `docs/CI.md` quotes the error
   without a port.

Approved with these changes.

## Run

- `npm run ci:test`: 35 tests pass, the four new ones included.
- The CI assertion, run with a fake range of 20000–60999: fails with the annotation, exit 1; with this
  computer's 32768–60999 and the highest port 26429 it passes.
- `supabase stop`, `supabase start`: the stack listens on 26421 and 26422; nothing on the old ports.
- `./run-tests.sh`: all checks passed (TypeScript, Jest, parity harness, CI scripts, pgTAP, ESLint);
  `supabase db lint --level error` clean; `npm run build` passed.
- The test stack on the new ports (`PARITY_NEXT_PORT=3100 npm run parity:serve`): the Playwright smoke tests
  (4 passed); the app's `npm run e2e:api` (5 suites, 26 tests) and `npm run push:check` passed.
- `git grep -n '5642[0-9]' -- . ':!docs/plans'` prints nothing.

## After the code review

An independent review of the whole diff confirmed the port moves, the parser against the real file (a port
moved to 40000, a repeated port and an empty file all fail), the workflows' YAML and step counts, that the
Deploy reaches this change only through `e2e.yml`, the docs and the hygiene. No blocker. Fixed before the
branch was pushed:

1. **Each commit passes its own test**: `.env.example` moved to 26421 only in the docs commit, so the commit
   with the guard failed its `.env.example` test. The unpushed commits were regrouped: the config, the guard,
   its check script and `.env.example` together; the workflows with `docs/CI.md`; then the other docs.
2. **`[[array of tables]]`**: the parser read the ports under one as the section before it. Its header now
   ends the section, with a test.
3. **One check, the same rules**: the workflows' three copies of the inline check became
   `scripts/ci/supabase-ports-check.sh`, which reads the ports as the parser does (only the local sections,
   indented lines, comments). `supabase-ports.test.ts` runs it against fake ranges and configs: it passes on
   32768–60999, fails with the annotation on 20000–60999, and fails when it finds no port.
4. The guard's header no longer claims more than the default range.

After the fixes: `npm run ci:test` 39 tests pass; the script on this computer prints "Ephemeral ports:
32768-60999. The highest Supabase port: 26429."; `./run-tests.sh` passes again.
