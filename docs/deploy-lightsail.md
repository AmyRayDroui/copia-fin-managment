# Deploying HomeLedger on a Lightsail instance (runbook)

This is a checklist **for you to carry out**. Nothing in it has been run by the repo's tooling: the
compose stack, Dockerfiles and workflow were verified locally only (see "What was and was not
tested" at the end). `example.com` stands for your domain; every `CHANGE_ME` is a value you generate.

What you end up with:

- **Backend on Lightsail** at `api.example.com`: one Ubuntu host running Docker Compose (`caddy`,
  `api`, `worker`, `migrate`, `postgres`, `rabbitmq`), HTTPS from Let's Encrypt via Caddy, images
  built by GitHub Actions and pulled from GHCR, secrets only in a `.env` on the host.
- **Web app on Vercel** at `example.com` (section 8b), calling the API cross-origin. Next.js stays off
  the small host, so its build and runtime memory are Vercel's problem.

## 0. Prerequisites

- A domain you control (Clerk production instances require one, and HTTPS needs it anyway).
- An AWS account (Lightsail, and S3 for backups), a Clerk account, admin access to the GitHub repo.
- The repo's `main` branch with the `Deploy` workflow merged.

## 1. Create the instance

1. Lightsail -> Create instance -> Linux/Unix -> **OS only: Ubuntu 24.04 LTS** (not an app blueprint).
2. Plan: **at least 4 GB RAM / 2 vCPU** (Postgres + RabbitMQ + three Node processes). The compose
   file caps memory per service (about 3.4 GB in total) assuming this size.
3. Enable **automatic snapshots** on the instance (also see `docs/backup-restore.md`).
4. Networking -> **create a static IP** and attach it (the IP must not change when you stop/start).

**Port-conflict check (SPEC 14.3).** If you used a pre-baked image (for example an "openclaw" image),
it may already run its own web stack on 80/443. On the instance:

```sh
sudo ss -ltnp | grep -E ':(80|443)\s'
```

Anything listed must be stopped and disabled (`sudo systemctl disable --now <unit>`, or
`docker stop`/remove its containers) before Caddy can bind those ports. Prefer a clean OS-only image.

## 2. DNS

Create an **A record** `api.example.com` -> the static IP (Caddy serves the single name in `DOMAIN`).
`example.com` itself points at Vercel (section 8b). Wait until `dig +short api.example.com` returns the IP. Caddy cannot
get a certificate before this resolves.

## 3. Firewall (Lightsail -> instance -> Networking -> IPv4 firewall)

| Port | Protocol    | Source                                          |
| ---- | ----------- | ----------------------------------------------- |
| 80   | TCP         | any (HTTP -> HTTPS redirect and ACME challenge) |
| 443  | TCP and UDP | any (HTTPS, HTTP/3)                             |
| 22   | TCP         | **your own IP only**                            |

Remove any other rule. Postgres and RabbitMQ publish no host ports at all; do not add rules for them.
Note: the browser-based SSH in the Lightsail console comes from AWS ranges, so restricting 22 means using
your own SSH client. Docker-published ports bypass `ufw`, so rely on the Lightsail firewall.

## 4. Install Docker and the compose plugin

Follow the official instructions for Ubuntu ("Install using the apt repository" in the Docker Engine
docs), then:

```sh
sudo systemctl enable --now docker
docker compose version      # the compose plugin (v2) must answer
```

## 5. Deploy user and SSH key for CD

On the instance:

```sh
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy      # note: docker group access is root-equivalent on this host
sudo install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
```

On **your machine**, create a key used only for deployments:

```sh
ssh-keygen -t ed25519 -f ./homeledger-deploy -C "homeledger-ci" -N ""
```

Append `homeledger-deploy.pub` to `/home/deploy/.ssh/authorized_keys` on the host (mode 600, owner
`deploy`). Keep the private key for step 8, then delete the local copy. In `/etc/ssh/sshd_config`
make sure `PasswordAuthentication no` and `PermitRootLogin no`, then `sudo systemctl reload ssh`.

Get the host key to pin in CI (compare the fingerprint with `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`
run on the host, so you are not trusting the network):

```sh
ssh-keyscan -t ed25519 <static-ip>    # the single line this prints is DEPLOY_KNOWN_HOSTS
```

## 6. The `.env` on the host

```sh
sudo -iu deploy
mkdir -p ~/homeledger && cd ~/homeledger
# copy infra/.env.prod.example from the repo to ~/homeledger/.env (scp from your machine), then:
chmod 600 .env
nano .env
```

Fill every `CHANGE_ME`: `DOMAIN`, `ACME_EMAIL`, `IMAGE_REGISTRY` (`ghcr.io/<your lowercase GitHub
owner>`), `POSTGRES_PASSWORD`, `RABBITMQ_DEFAULT_PASS` (`openssl rand -hex 24`, letters and digits only),
and the Clerk values from step 7. CD later rewrites only the `IMAGE_REGISTRY` and `IMAGE_TAG` lines.
`DATABASE_URL` and `RABBITMQ_URL` are assembled by the compose file from the parts above.

## 7. Clerk production instance

In the Clerk dashboard, create a **Production** instance for `example.com` (the development instance
you use locally stays separate).

1. Add the DNS records Clerk asks for (CNAMEs for its frontend API / account portal / mail) at your DNS
   provider and wait until Clerk shows them verified, then deploy the certificates it requests.
2. Social providers (Google, etc.) need **your own** OAuth credentials in a production instance.
3. Keys (API keys page; labels move around, look for these names):
   - **Publishable key** `pk_live_...` -> Vercel env `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (section 8b).
   - **Secret key** `sk_live_...` -> Vercel env `CLERK_SECRET_KEY` (sensitive). Not on the host.
   - **JWT public key** (PEM, "Show JWT public key" under the API keys / Advanced section) ->
     `CLERK_JWT_KEY` in the host `.env`, on one line, single-quoted, with literal `\n` between lines:
     `CLERK_JWT_KEY='-----BEGIN PUBLIC KEY-----\nMIIB...\n...\n-----END PUBLIC KEY-----'`.
4. Origins: `CLERK_AUTHORIZED_PARTIES=https://example.com` (exact origin, no trailing slash). Tokens issued
   to any other origin are rejected. This is the **web** origin on Vercel, not the API's. Set the Clerk
   instance's home URL to the same origin.
5. `CORS_ORIGINS=https://example.com` in the host `.env`: the browser calls `api.example.com`
   cross-origin (GraphQL, uploads). The WebSocket needs no CORS.

Mobile (later): use the same production keys and point `EXPO_PUBLIC_API_URL` at `https://api.example.com`.

## 8. GitHub configuration

Settings -> Environments -> **New environment `production`**:

- **Required reviewers**: add yourself (every deploy waits for your approval).
- **Deployment branches**: _Selected branches_ -> `main` only.
- Environment **secrets**: `DEPLOY_HOST` (static IP or hostname), `DEPLOY_USER` (`deploy`),
  `DEPLOY_SSH_KEY` (full private key, from step 5), `DEPLOY_KNOWN_HOSTS` (the `ssh-keyscan` line).

Settings -> Secrets and variables -> Actions -> **Variables** (public values, not secrets):

| Variable     | Value                                                               |
| ------------ | ------------------------------------------------------------------- |
| `API_DOMAIN` | `api.example.com` (used by the post-deploy health check)            |
| `DEPLOY_DIR` | optional, default `homeledger` (relative to the deploy user's home) |

Also: Settings -> Actions -> General -> "Fork pull request workflows" -> require approval for all
outside contributors. The deploy workflow never runs on pull requests; it runs after a successful
`CI` run on `main` (or by manual dispatch on `main`), and still waits for the environment approval.
No GHCR token is stored on the host: each deploy logs in with that run's short-lived `GITHUB_TOKEN`
and logs out again.

## 8b. Web app on Vercel

1. Vercel -> Add New -> Project -> import this GitHub repo.
2. **Root Directory**: `apps/web`. Keep "Include source files outside of the Root Directory" on (the
   build needs the workspace packages). `apps/web/vercel.json` sets the install and build commands:
   `pnpm install --frozen-lockfile` and `turbo run build --filter=@hl/web` from the repo root.
3. **Node.js version**: 22.x (Settings -> Build and Deployment).
4. **Environment variables**, scope **Production**:

   | Variable                            | Value                                                             |
   | ----------------------------------- | ----------------------------------------------------------------- |
   | `NEXT_PUBLIC_API_URL`               | `https://api.example.com` (the browser derives `wss://…` from it) |
   | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `pk_live_...`                                                     |
   | `CLERK_SECRET_KEY`                  | `sk_live_...` (mark it Sensitive)                                 |
   | `ENABLE_EXPERIMENTAL_COREPACK`      | `1` (so Vercel uses the repo's pinned pnpm version)               |

   A production build fails on purpose if either `NEXT_PUBLIC_*` value is missing, instead of
   shipping the localhost/placeholder defaults.

5. **Domains**: add `example.com` to the project and create the DNS record Vercel shows.
6. **Preview deployments** (`*.vercel.app`) can't sign in with production Clerk keys, and their origin
   isn't in `CLERK_AUTHORIZED_PARTIES`/`CORS_ORIGINS`. Leave Preview without env vars (the build
   then uses placeholders and the pages render signed-out), or disable previews.

Vercel deploys `main` on every push by itself; the GitHub `Deploy` workflow only ships the backend.
Deploy the backend first when a change needs both (new API fields), since the web app goes live as soon
as Vercel finishes building.

## 9. First deploy

1. Make sure CI is green on `main`, then run **Actions -> Deploy -> Run workflow** (branch `main`) or
   push to `main`. Approve the `production` environment.
2. The workflow builds and pushes `homeledger-{api,migrate,worker}` to GHCR, copies
   `docker-compose.prod.yml` and `Caddyfile` to `~/homeledger`, pulls, runs the `migrate` one-shot,
   `up -d --wait`, and then polls `https://api.example.com/health`.
3. The first HTTPS request triggers certificate issuance (about a minute). Rate limits for Let's Encrypt
   apply: do not repeatedly wipe the `caddy_data` volume.

## 10. Verification checklist

- [ ] `https://api.example.com/health` returns `{"status":"ok"}`; `http://api.example.com` redirects to HTTPS.
- [ ] On the host: `docker compose -f docker-compose.prod.yml ps` shows everything healthy, and
      `docker compose ... exec api node -e "fetch('http://127.0.0.1:4000/ready').then(r=>r.text()).then(console.log)"`
      prints `{"status":"ok","checks":{"database":"up","rabbitmq":"up"}}` (`/ready` is internal only).
- [ ] `sudo ss -ltnp` on the host shows only 22, 80, 443 (and nothing on 5432/5672/15672).
- [ ] Open `https://example.com` (Vercel), sign in with Clerk; the dashboard loads.
- [ ] **A Clerk token reaches `me`:** in the browser console on the signed-in site run
      `await (await fetch('https://api.example.com/graphql',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+await window.Clerk.session.getToken()},body:JSON.stringify({query:'{ me { id locale } }'})})).json()`
      and expect `data.me`, not `UNAUTHENTICATED`.
- [ ] Upload a small fake `.xlsx`; progress updates live (this exercises the WebSocket through Caddy)
      and rows appear.
- [ ] `docker compose logs api` shows JSON lines and no `authorization` header values.
- [ ] A bad token is rejected: `curl -s https://api.example.com/graphql -H 'content-type: application/json' -H 'authorization: Bearer nope' -d '{"query":"{ me { id } }"}'` returns `UNAUTHENTICATED`.

## 11. Rollback

Images are tagged with the commit SHA, so rolling back is re-pointing the tag:

```sh
cd ~/homeledger
grep '^IMAGE_TAG=' .env                      # note the current one
sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=<previous-sha>/' .env
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d --wait
```

Do **not** use `run --rm migrate` when rolling back. Migrations only go forward: if the bad release
shipped a migration the old code cannot live with, restore the database from a backup
(`docs/backup-restore.md`) instead. The next normal deploy moves `IMAGE_TAG` forward again.

## 12. Scheduled jobs on the host (backups and DLQ alert)

Install the AWS CLI v2 (AWS docs) for the `deploy` user. Lightsail instances cannot use IAM roles, so
create a dedicated **IAM user** whose only permission is `s3:PutObject` on `arn:aws:s3:::CHANGE_ME_BUCKET/homeledger/*`
and store its keys with `aws configure` as the `deploy` user (file mode 600). Add a bucket lifecycle rule
to expire old dumps (the script never deletes from S3).

Add to `~/homeledger/.env`: `BACKUP_S3_URI`, `BACKUP_KEEP_DAYS`, and optionally `HEALTHCHECK_PING_URL`
(a free healthchecks.io check: it alerts when pings stop arriving _or_ `/fail` is pinged). The scripts
read the file through the unit below.

`/etc/systemd/system/homeledger-backup.service` and `.timer` (nightly 03:15):

```ini
[Unit]
Description=HomeLedger Postgres backup

[Service]
Type=oneshot
User=deploy
WorkingDirectory=/home/deploy/homeledger
EnvironmentFile=/home/deploy/homeledger/.env
Environment=COMPOSE_FILE=/home/deploy/homeledger/docker-compose.prod.yml
ExecStart=/home/deploy/homeledger/backup/pg-backup.sh
```

```ini
[Unit]
Description=Nightly HomeLedger backup

[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true

[Install]
WantedBy=timers.target
```

The scripts live in the repo (`infra/backup`, `infra/monitor`) and are not copied by CD: place them
once, for example `scp -r infra/backup infra/monitor deploy@host:homeledger/` and `chmod +x`.
(`EnvironmentFile` with the quoted multi-line values is fine; systemd ignores variables it does not need.)

DLQ alert, every 10 minutes (cron, as `deploy`; `crontab -e`):

```cron
*/10 * * * * set -a; . /home/deploy/homeledger/.env; set +a; COMPOSE_FILE=/home/deploy/homeledger/docker-compose.prod.yml /home/deploy/homeledger/monitor/dlq-check.sh >> /home/deploy/homeledger/dlq-check.log 2>&1
```

It exits non-zero and prints the queue names when any `*.dlq` has messages, and pings
`HEALTHCHECK_PING_URL` (and `/fail`) if set. Enable the email/Telegram/Slack integration on the
healthchecks.io check to be notified. Inspect or purge a DLQ with `docker compose exec rabbitmq rabbitmqctl list_queues name messages`.

## 13. What was and was not tested

Verified locally by the author (Docker Desktop, no cloud): the three images build and boot, `/health`
and `/ready`, the full compose stack behind Caddy's internal CA (HTTPS, WebSocket upgrade, upload
size limit, no host ports for Postgres/RabbitMQ), the backup/restore scripts against a throwaway Postgres.

**Not verified** (you will meet these first on the real host): Let's Encrypt issuance, the GHCR push
and the SSH deploy job, real Clerk production tokens, S3 upload, Lightsail firewall and snapshots,
systemd/cron units. Plan for a first deploy with surprises; the rollback and verification sections above are
for that.
