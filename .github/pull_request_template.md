## What and why

<!-- What this change does, for whom, and why. Link the issue or conversation if there is one. -->

## How it was tested

<!-- Commands run, pages checked (desktop 1440px, tablet 768px, phone 360px), test data used. -->

## Checklist

- [ ] CI is green: format, lint, typecheck, unit tests, build, database, end-to-end (smoke and full), API parity, security.
- [ ] Tests added or updated for the change (Jest, pgTAP, Playwright as it applies).
- [ ] No secrets, keys, tokens or personal data in the code, the tests, the logs or this description. New settings are in `.env.example` with placeholders only.
- [ ] Migrations reviewed: expand only (backward compatible with the code already live), pgTAP test added, applied cleanly on a fresh database (`npm run db:reset`).
- [ ] API responses keep their contract (`npm run parity:check`: 0 diff), or the difference is intended and explained.
- [ ] Screenshots or a short recording for every UI change (storefront: pastel skin, light and dark; admin).
- [ ] Payments touched? If yes: amounts still come from the server, webhooks are verified, and the PayFast sandbox flow was retested (docs/PAYMENTS.md).
- [ ] Docs updated where behaviour changed (CLAUDE.md, docs/, the privacy policy for any new data collected or shared).

## Screenshots

<!-- Before / after, for UI changes. -->

## Rollback plan

<!--
How to undo this if it misbehaves in production. Usually: Actions → Rollback for the app, then revert the
merge commit on main in a pull request (deploy.yml redeploys the previous code; docs/CICD.md, section 8). Migrations are expand-only, so the previous code still runs on the new
schema; say so, or describe the contract step that must wait. Note any data that would need fixing.
-->
