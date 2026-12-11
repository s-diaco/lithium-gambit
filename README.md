# Lithium Gambit

Play puzzle notes in the browser. Each note is a markdown file named `chess puzzle <id>.md` with a `[FEN "..."]` header and a move line. Notes whose move line is only `*` are skipped.

```bash
cp .env.example .env
# set LITHIUM_CARDS_DIR to the folder of notes
docker compose up --build
```

Open `http://localhost:8080`.

The side that erred on the first move, when that move is marked blunder, mistake, or inaccuracy, is played automatically. You play the other side and must match the line. Otherwise you play the side to move.

## Self-host stack

`deploy/selfhost.yml` is an overlay for the Traefik stack. Copy it to `lithium/lithium.yml` in that repository, then set these in the stack `.env` (not in git):

- `LITHIUM_HOST` — public name, default `lithium.opencloud.test`
- `LITHIUM_SRC` — `/Users/diaco/python/repos/github.com/s-diaco/lithium-gambit`
- `LITHIUM_CARDS_DIR` — host directory of the notes. Reviews are written back into each note's `<!--SR:...-->` line.

Append `:lithium/lithium.yml` to `COMPOSE_FILE` and recreate the stack. Point DNS for `LITHIUM_HOST` at the server before expecting a certificate.
