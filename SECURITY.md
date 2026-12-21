# Security policy

[Français](SECURITY.fr.md) · **English**

## Reporting a vulnerability

**Do not open a public issue** for a security flaw.

Report it privately with **GitHub security advisories**: the repository's **Security** tab →
**Report a vulnerability**. Only the project maintainers can see the report.

If possible, include:

- the affected version or commit;
- a description of the flaw and its impact (access to another company's data, role escalation, bypassing the
  approval of MCP actions, injection, etc.);
- steps to reproduce it or a proof of concept;
- a suggested fix, if you have one.

We acknowledge receipt as soon as possible and keep you informed until it is fixed. Please allow a reasonable delay
before any public disclosure; we will credit you in the advisory if you wish.

## Supported versions

Only the latest version of the main branch receives security fixes.

## Installation best practices

- Never publish your `.env` file; generate strong secrets (`openssl rand -base64 32`).
- Keep the application behind an HTTPS proxy; the default published port only listens on `127.0.0.1`.
- Turn on 2FA (`APP_ENCRYPTION_KEY`) for administrator accounts.
- In production, use the restricted PostgreSQL roles (`crm_app` with RLS, `mcp_readonly`) described in the README.
- Try new versions with `APP_ENV=staging` (no real sends) before production.
