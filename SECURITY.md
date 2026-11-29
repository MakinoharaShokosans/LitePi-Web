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

`/api/health`, `/api/auth` and `/api/auth/status` are the only endpoints reachable without
the cookie, and `/api/health` answers `{"ok":true}` and nothing else — no version, no
paths, no session names.

## Reporting a vulnerability

Do **not** open a public issue. Report it privately through GitHub's
[security advisory](https://github.com/MakinoharaShokosans/LitePi-Web/security/advisories/new)
form, or by email to the address in `package.json`.

Please include: the version (`package.json`), your `litepi.config.json` with secrets
removed, the steps to reproduce, and what an attacker gains. Expect an answer within a
week; this is a small project maintained in spare time.
