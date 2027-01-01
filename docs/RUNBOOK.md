# Runbook

## Local setup

See the main [README](../README.md#run-it-locally). `docker-compose.yml` holds throwaway passwords that are safe only on your own computer.

## Database roles

| Role | Used by | Power |
|---|---|---|
| `vento_owner` | Migrations | Owns the tables |
| `vento_app` | The API | Reads and writes one estate at a time. Owns nothing |
| `vento_platform` | Platform tools | Sets up estates |

None may be a superuser or bypass row-level security. The API checks this when it starts and stops if it isn't true.

## Before any real data (not done yet)

- Choose a Nigerian host, and create the three roles with strong passwords.
- Make `vento_owner` the owner of the database before migrating. Otherwise migration `0004` can't stop other roles making temporary tables, and PostgreSQL only warns about it.
- Serve the estate admin site and the API from one address: pass `/api` to the API without the prefix, and keep the `Origin` header.
- Connect an SMS provider. Until then the API refuses to start in production.
- Put the API behind a proxy with HTTPS, and set `TRUSTED_PROXY_COUNT` to match.
- Set up backups, and test a restore.
- Set up monitoring and a written plan for a data breach.

## If `AUTH_SECRET` leaks

Replace it and restart the API. Codes already sent stop working, and people ask for a new one. Sessions don't depend on it. End them separately if they may be at risk.
