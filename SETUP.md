# Local setup

The whole application is the Next.js app in this repository. Its backend runs inside Next and uses
Supabase (Postgres + Auth), which runs locally in Docker through the Supabase CLI. There is no
separate backend server to start.

## Prerequisites

- Node.js 22 and npm
- Docker, running
- [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) 2.x (`supabase --version`)
- Google Chrome, only for the browser tests (`npm run test:e2e`)

## First run

```bash
npm install
supabase start                  # first run downloads the images; prints the local URLs and keys
cp .env.example .env.local      # then fill it in (below)
npm run db:reset                # migrations + seed data + login accounts (prints the logins)
npm run dev                     # http://localhost:3000
```

This project's Supabase uses its own ports (API 26421, DB 26422, see `supabase/config.toml`), so it
can run next to another project's local Supabase.

### `.env.local`

| Variable                                                               | Value                                                                                                                                   |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_URL`                                                         | `API_URL` from `supabase status -o env` (`http://127.0.0.1:26421`)                                                                      |
| `SUPABASE_PUBLISHABLE_KEY`                                             | `PUBLISHABLE_KEY` from `supabase status -o env`                                                                                         |
| `SUPABASE_SECRET_KEY`                                                  | `SECRET_KEY` from `supabase status -o env`. It bypasses row level security: keep it server-side                                         |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | the Cloudinary account for images. Without them, everything works except uploading an image                                             |
| `CLOUDINARY_FOLDER`                                                    | `bdh/development`, so local uploads stay out of the production folder                                                                   |
| `NEXT_PUBLIC_SITE_URL`                                                 | `http://localhost:3000`: the base of password-reset links, canonical URLs, the sitemap and robots.txt                                   |
| `RESEND_API_KEY`                                                       | for the contact form and password-reset emails. Without `EMAIL_FROM`, Resend's test sender only delivers to the account owner's address |
| `EMAIL_FROM`                                                           | optional locally; in production a sender on a domain verified in Resend                                                                 |
| `CONTACT_EMAIL_TO`                                                     | where contact-form messages go                                                                                                          |

The local Supabase keys are the CLI's defaults and don't change between restarts.

## Logins

`npm run db:reset` (or `npm run db:seed`) prints them:

| Kind          | Login                               | Password          |
| ------------- | ----------------------------------- | ----------------- |
| customer      | `ali@example.com` or `03001234567`  | `password123`     |
| customer      | `sara@example.com` or `03007654321` | `password456`     |
| customer      | `Mixed.Case@Example.com`            | `password789`     |
| admin         | `superadmin`                        | `superadmin123`   |
| stock manager | `stockmanager`                      | `stockmanager123` |
| admin         | `legacyadmin`                       | `legacyadmin123`  |

Customers log in at `/login` (email or phone), admins at `/admin/login` (username). New customers
register at `/register`. Admins have no sign-up page; create one with:

```bash
npm run admin:create -- --username ayesha --email ayesha@bdh.local --password secret1 --role admin   # or stock_manager
```

## Everyday commands

| Command                                                        | What it does                                                                                    |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `supabase start` / `supabase stop`                             | start / stop the local database and Auth (data is kept)                                         |
| `npm run db:reset`                                             | recreate the database from the migrations and `supabase/seed.sql`, then the logins              |
| `npm run db:seed`                                              | create the logins of seeded accounts that have none (after `supabase start` on a fresh machine) |
| `supabase migration new <name>`                                | a new schema migration in `supabase/migrations/`; apply it with `npm run db:reset`              |
| `psql postgresql://postgres:postgres@127.0.0.1:26422/postgres` | a SQL shell on the local database                                                               |
| `npm run dev`                                                  | the app at http://localhost:3000                                                                |
| `./run-tests.sh`                                               | type checks, unit tests and database tests; see `TESTING.md`                                    |

The API parity suite and the browser tests reset the local database to the seed data when they run.

## Troubleshooting

- **`supabase status failed (is the local stack running?)`**: start Docker, then `supabase start`.
- **`SUPABASE_URL is not set`** in the dev server log: `.env.local` is missing the Supabase variables; restart `npm run dev` after adding them.
- **Login fails right after `supabase db reset`**: the logins are recreated by `npm run db:seed` (`npm run db:reset` runs both).
- **Image upload fails with `Must supply api_key`**: the Cloudinary variables are missing.
- **Port already allocated** on `supabase start`: another stack uses 26420–26429; change the ports in `supabase/config.toml`.
