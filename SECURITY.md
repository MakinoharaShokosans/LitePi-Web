# Security

LitePi-Web is a remote control for an agent that runs tools on your machine. Anything that
can reach the bridge can read your conversations, run commands as you, and see every
provider key pi holds. Treat the port like an SSH port, not like a static site.

## Threat model

In scope, by design:

- **The bridge is reachable by someone who should not have it.** Mitigations: the login
  gate, the origin check on state-changing requests, the failure limiter.
- **A model reply contains hostile content.** Markdown is sanitized with DOMPurify; remote
  images are not loaded until clicked; ANSI escapes are parsed, not interpreted.
- **A path outside the workspace is requested.** File reads, reverts and diffs resolve
  inside the workspace and refuse anything that escapes it.

Out of scope:

- **Someone who already has your shell.** The bridge runs with your privileges; it is not a
  sandbox and does not pretend to be one.
- **TLS.** The bridge speaks plain HTTP. On an untrusted network put it behind a reverse
  proxy with TLS, or behind a private overlay network (Tailscale, WireGuard, an SSH tunnel).
- **The password strength.** 4–8 letters and digits is a deliberate product choice — enough
  to stop a stranger on your LAN, not enough to survive the open internet. The bridge rate
  limits failures (5 per minute), and `POST /api/auth/logout-all` rotates the cookie
  secret, which signs every device out at once. Changing `password` alone does not: the
  secret is independent of it, so revoke sessions separately when you rotate the password.

## Defaults that matter

| Setting | Default | Why |
| --- | --- | --- |
| `host` | `127.0.0.1` | loopback only until you ask for more |
| `password` | none | the bridge **refuses to start** on a wildcard host (`0.0.0.0`, `::`) without one |
| `LITEPI_OPEN` | off | the console never opens a browser you did not ask for |
| `startup.openSession` | off | starting the bridge spawns no agent |
| session idle timeout | 1 hour | a forgotten process stops itself |
| `auth-secret` | `0600`, regenerated when shorter than 32 characters | the cookie's HMAC key: readable by another local user, it forges a session |
| `allowOrigins` | empty | extra origins that may POST to the bridge; only a dev proxy needs it, and it widens nothing else — the Host check still runs |

`/api/health`, `/api/auth` and `/api/auth/status` are the only endpoints reachable without
the cookie, and `/api/health` answers `{"ok":true}` and nothing else — no version, no
paths, no session names.

## State and secrets on disk

The bridge keeps its own files in `<agentDir>/litepi-web/` so that nothing pi reads or writes
is touched. Protection is the file system's: none of this is encrypted, and all of it is as
private as your user account.

- `workspaces.json` — which directories the console has open, which one is active, and which
  session was painted there last. No conversation content, but it does name paths on your
  disk.
- `auth-secret` — the HMAC key behind the session cookie, written `0600`. The startup check
  tightens a secret that other users can read, because a readable one is a forged cookie and
  therefore a skipped password; a secret shorter than 32 characters is replaced, which signs
  every device out at once.
- `trash/<timestamp>/` — session folders the bridge moved out of pi's `sessions/` tree when
  their project no longer exists. These are transcripts, so they have exactly the sensitivity
  of `sessions/` itself: they stay on this machine, nothing is uploaded, and the bridge never
  deletes them. Recovery is a `mv` back into `sessions/`; to dispose of them, delete the
  folder.

A `workspaces.json` that is not valid JSON is renamed to `workspaces.json.corrupt-<stamp>`
rather than deleted: the console then starts with no projects, and the old file is still
there if you want to read or restore the list. It is not read again, so remove it when you
are done with it.

The startup check runs once before the bridge listens, and `litepi-web doctor` runs the same
check in report-only mode. Neither touches pi's own files: a `settings.json` that does not
parse is reported, not rewritten.

## Reporting a vulnerability

Do **not** open a public issue. Report it privately through GitHub's
[security advisory](https://github.com/MakinoharaShokosans/LitePi-Web/security/advisories/new)
form, or by email to the address in `package.json`.

Please include: the version (`package.json`), your `litepi.config.json` with secrets
removed, the steps to reproduce, and what an attacker gains. Expect an answer within a
week; this is a small project maintained in spare time.
