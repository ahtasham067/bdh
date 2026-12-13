# Plan: the app contract's overlapping `oneOf`s become `anyOf`

## Context

The app's new live end-to-end runs (bdh-app `npm run e2e:api`) check every real answer from the test stack against `docs/APP/openapi.yaml` with Ajv. Three kinds of answer fail although the server answers exactly as the contract describes. In each case the schema is a `oneOf` whose branches overlap, so a valid body matches two branches, and `oneOf` then rejects it (JSON Schema: exactly one must match).

| Where (`docs/APP/openapi.yaml`)  | Real answer                                           | Branches it matches                                              |
| -------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------- |
| `GET /api/brands` 200, each item | `{id, name, slug, description, productCount, active}` | `BrandSummary`, and `BrandDetail` (its `categories` is optional) |
| `POST /api/orders` 422           | `{message, errors}`                                   | `OrderRefused`, and `ErrorsOnly`                                 |
| `components/responses/NotFound`  | `{status: 404, error: "Not Found"}`                   | `RailsError`, and the `{status, error}` object                   |

The same overlap can happen in `POST /api/auth/change-password`:

- the 401 (`MessageError` or `RailsError`): a body with both `message` and `error` matches both;
- the 422 (`MessageError` or `ErrorsOnly`): a body with both `message` and `errors` matches both.

## Change

- These five `oneOf`s become `anyOf`. The bodies they allow stay the same; the only difference is that a body matching two branches is valid. (`BrandDetail` is `BrandSummary` plus an optional `categories`, so in the brands `anyOf` its branch adds nothing to validation; it stays for the types and the reader.)
- The other `oneOf`s stay as they are, because their branches can't overlap:
  - null or an object;
  - a string or an integer;
  - a `Decimal` string or null;
  - a string or a number.
- `info.version` stays 1.0.0: nothing a client sends or receives changes.
- API_CONTRACT.md doesn't mention `oneOf`, so no other document changes.

Then the app pins this commit (bdh-app `openapi/PINNED_COMMIT`, `npm run api:types`). openapi-typescript makes the same union from `anyOf` as from `oneOf`, and bdh-app's `api:check` confirms the types.

## Checks

- Nothing in this repository reads `docs/APP/openapi.yaml` (no script, test or workflow), so the website's own checks only confirm nothing else changed. The pull request still runs them, and the full end-to-end suite (`run-e2e`).
- The real checks are in the app:
  - an Ajv probe: the bodies in the table validate against the changed schemas, and bodies the contract refuses still fail;
  - `openapi-typescript` gives the same `src/api/schema.d.ts` (`api:check`);
  - the live run (`npm run e2e:api`) is green against this contract.

## Review

An independent review (3 nits, all fixed): the plan formatted with Prettier, the checks section says the yaml has no consumer here, and the note on `BrandDetail`. It confirmed that the five branches overlap, that the other `oneOf`s are disjoint, and that the generated types are identical.
