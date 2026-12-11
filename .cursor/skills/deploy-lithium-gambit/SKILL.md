---
name: deploy-lithium-gambit
description: >-
  Deploy Lithium Gambit from the GitHub main branch to the production server
  at gambit.faryad.top. Use when the user asks to deploy, release, ship, or
  update production, the live site, or the self-host server.
---

# Deploy Lithium Gambit

Deploy the `main` branch from https://github.com/s-diaco/lithium-gambit. Do not deploy a local dirty tree or a feature branch. Do not print `.env` values. Do not restart the rest of the stack.

## Where it runs

- SSH: `root@193.111.234.251`
- App checkout: `/root/lithium-gambit` (public clone of this repo)
- Stack: `/root/selfhost_stack` (compose project name `selfhost`)
- Overlay already on `COMPOSE_FILE`: `../lithium-gambit/deploy/selfhost.yml`
- Public URL: `https://gambit.faryad.top`
- Cards mount is writable. Reviews write `<!--SR:...-->` into the notes. Do not switch the mount back to read-only.

Required keys in `/root/selfhost_stack/.env` (leave them as they are):

- `LITHIUM_HOST=gambit.faryad.top`
- `LITHIUM_SRC=/root/lithium-gambit`
- `LITHIUM_CARDS_DIR` points at the OpenCloud flashcards directory inside the `selfhost_opencloud-data` volume (`.../Obsidian Vault/Chess/flashcards`)

## Steps

1. On the server, update only `main`:

```bash
git -C /root/lithium-gambit fetch origin main
git -C /root/lithium-gambit checkout main
git -C /root/lithium-gambit pull --ff-only origin main
```

If `pull --ff-only` fails, stop and show `git status`. Do not reset or discard server changes unless the user asks.

If `/root/lithium-gambit` does not exist:

```bash
git clone --branch main https://github.com/s-diaco/lithium-gambit.git /root/lithium-gambit
```

Then confirm `COMPOSE_FILE` in the stack `.env` contains `../lithium-gambit/deploy/selfhost.yml` once, and the three `LITHIUM_*` keys above are set. Do not echo the rest of the file.

2. Rebuild only this service, from the stack directory:

```bash
cd /root/selfhost_stack
docker compose up -d --build --no-deps lithium-gambit
```

3. Verify. A 404 in the first few seconds is Traefik catching the new container; retry once.

```bash
docker logs lithium-gambit --tail 20
docker inspect lithium-gambit --format '{{.State.Status}} {{range .Mounts}}{{.Destination}} rw={{.RW}} {{end}}'
curl -fsS https://gambit.faryad.top/api/health
```

Expect status `running`, `/cards` with `rw=true`, and `{"ok":true,"puzzles":N}` with N greater than 0. Open `https://gambit.faryad.top` and confirm the page title is Lithium.
