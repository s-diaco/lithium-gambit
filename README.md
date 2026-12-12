# Lithium Gambit

Play puzzle notes in the browser. Each note is a markdown file named `chess puzzle <id>.md` with a `[FEN "..."]` header and a move line. Notes whose move line is only `*` are skipped.

```bash
cp .env.example .env
# set LITHIUM_CARDS_DIR to the folder of notes
docker compose up --build
```

Open `http://localhost:8080`.

The first move in the line is played automatically as the opponent's move. You play the other side and must match the rest of the line.

## Self-host stack

`deploy/selfhost.yml` is an overlay for the Traefik stack. Copy it to `lithium/lithium.yml` in that repository, then set these in the stack `.env` (not in git):

- `LITHIUM_HOST` — public name, default `lithium.opencloud.test`
- `LITHIUM_SRC` — `/Users/diaco/python/repos/github.com/s-diaco/lithium-gambit`
- `LITHIUM_WEBDAV_URL` — OpenCloud WebDAV URL of the flashcards folder (e.g. `https://cloud.example.com/dav/spaces/<space-id>/Obsidian%20Vault/Chess/flashcards`). Reviews are written back into each note's `<!--SR:...-->` line via WebDAV `PUT` so OpenCloud updates checksums and syncs clients cleanly.
- `LITHIUM_WEBDAV_USER` — OpenCloud username
- `LITHIUM_WEBDAV_TOKEN` — OpenCloud App Token (created in OpenCloud Account Settings → App Tokens)

Append `:lithium/lithium.yml` to `COMPOSE_FILE` and recreate the stack. Point DNS for `LITHIUM_HOST` at the server before expecting a certificate.

## Credits

Chess pieces in `public/pieces/cburnett/` are the "cburnett" set by [Colin M.L. Burnett](https://en.wikipedia.org/wiki/User:Cburnett), taken from [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett), licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) (also available under GPLv2+).
