# Vendored Kaneo API

This directory contains the Kaneo API server source used by AionUi's Projects
feature. It is a source-only copy of the upstream monorepo, kept on its own
`pnpm` toolchain so AionUi's Bun workspace and lint/format rules do not apply
to it.

## Provenance

| Field           | Value                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------ |
| Upstream        | Kaneo (`https://github.com/usekaneo/kaneo`)                                                |
| Version         | `2.27.0`                                                                                   |
| Commit          | `fda5bbeca95915667d5c068514e829d4f12745f5`                                                 |
| Copied          | 2026-12-02                                                                                 |
| License         | MIT (see `LICENSE`)                                                                        |
| Included        | `apps/api`, `packages/*`, `i18n`, root workspace files, API and compose Docker definitions |
| Not included    | `apps/web`, screenshots, charts, deploy scripts, upstream `.git` and build output          |

The API server is a Hono application backed by PostgreSQL. AionCore remains the
only client that talks to it from AionUi; the renderer never receives Kaneo
credentials.

## Local development

```bash
# once, from the repository root
pnpm --dir vendor/kaneo install --frozen-lockfile

# build the workspace packages and API bundle
pnpm --dir vendor/kaneo --filter @kaneo/permissions build
pnpm --dir vendor/kaneo --filter @kaneo/api build

# run the API in watch mode
pnpm --dir vendor/kaneo --filter @kaneo/api dev
```

The managed service in AionUi defaults to this checkout (`vendor/kaneo`). Set
`KANEO_DEV_CHECKOUT` to override it.

## Updating

1. Check out the desired upstream revision in a separate clone.
2. Copy `apps/api`, `packages`, `i18n`, and the root workspace files over this
   directory, excluding `node_modules`, `dist`, `.turbo`, and `data`.
3. Update the provenance table above.
4. Run `pnpm --dir vendor/kaneo install --frozen-lockfile` and the API build.
5. Re-run the Kaneo proxy tests in AionCore and the Projects unit tests.

Do not add AionUi-specific behavior here unless it cannot live in AionCore. The
API is a vendored dependency, not a fork with independent feature work.
