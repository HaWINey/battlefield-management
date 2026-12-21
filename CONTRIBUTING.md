# Contributing to Battlefield Management

[Français](CONTRIBUTING.fr.md) · **English**

Thanks for your interest! Issues, ideas and pull requests are welcome.

## Before you start

- For a significant change, open an **issue** or a **discussion** first to talk about it.
- For a security flaw, do **not** open a public issue: see [SECURITY.md](SECURITY.md).
- The interface and messages are in **French (Québec)**; the code (names, comments) is mostly in French too.

## Set up your environment

See the [Development and tests](README.md#development-and-tests) section of the README (Node.js 20, PostgreSQL 16,
`npm ci`, `npx prisma migrate deploy`, `npm run dev`).

## Code rules

- **No secrets, no real data** in commits: no `.env`, API keys, emails, phone numbers or addresses of real people.
  Use `example.com`, `555-01xx` and the fictional company "Exemple Construction".
- Schema changed → a **Prisma migration** in the same commit (`npx prisma migrate dev --name <name>`).
- New environment variable → declared in `app/src/lib/config/variables.ts` **and** in `.env.example`.
- Add or update the tests (Vitest) for what you change.
- Before opening the pull request: `cd app && npm run check` (types, lint, tests) must pass.
- One pull request = one topic; explain the why, and attach a screenshot for a visual change.

## Contribution license

The project is released under the **Sustainable Use License 1.0**, and the project owner may also offer **other
licenses** (resale, hosted service). To keep that possible:

By submitting a contribution (code, documentation, files), you confirm you have the right to do so and **agree that
it is distributed under the Sustainable Use License 1.0 and that the project owner may relicense it under other
licenses, including commercial ones**. You keep your copyright.

If you cannot accept these terms, please do not submit a contribution.
