# Release notes

## Administrator user management

Administrators now get a **User management** tab in Settings. It lists every
Kaneo account with its role and status, and supports creating, editing,
resetting the password of, and deleting accounts. Ordinary users do not see the
tab, and `/settings/users` renders a not-authorized state for them.

Everything is proxied through AionCore (`/api/kaneo/admin/users*`) using the
signed-in administrator's stored Kaneo session. Non-administrators receive
`403 FORBIDDEN` before any upstream call. Upstream `403` and `409` responses
keep their original messages, so guard rails such as the built-in administrator
or a team owner cannot be deleted are shown verbatim.

## Upgrade note: one-time re-login for administrators

Migration `049_kaneo_session_system_role.sql` adds an additive
`system_role TEXT NOT NULL DEFAULT 'user'` column to `kaneo_sessions`. Existing
rows keep the safe default, so sessions created before the upgrade are treated
as ordinary users even when the Kaneo account is an administrator.

After upgrading, **each administrator must sign out and sign in once** to
populate the stored role. Until then the User management tab stays hidden. No
other data is migrated, and ordinary users do not need to re-login for this
change.

## Checks run

| Check                                                                 | Result                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------- |
| `cargo test --offline -p aionui-kaneo --lib --test session_flow`      | 22 unit + 3 session tests pass                                |
| `bunx vitest run` on the admin guard, page, dialogs, and settings nav | 4 files, 13 tests pass                                        |
| Packaged Linux app: admin sees the tab and manages accounts           | create, edit, reset password, and delete reach the backend    |
| Packaged Linux app: ordinary user                                     | tab hidden, direct route denied, `/api/kaneo/admin/users` 403 |
| `node scripts/check-i18n.js`                                          | pass for the new `users*` keys in all 13 locales              |

## Artifact

`out/AionUi-2.2.2-linux-amd64.deb` 343,850,816 bytes, SHA256
`888e8c787959ae10c98ef3b8da0b543daf7e0e42ce5c7b8c6eea96134ef40c8f`.

The installer bundles the `aioncore` binary rebuilt for this change
(`df778771adbf5c7919f4f697bd8a2a271caaba46acbc9dae3eb46889e6821edd`).
