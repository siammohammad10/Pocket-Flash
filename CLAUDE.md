# Working on PocketFlash

Read this, then `ROADMAP.md`, and `git log` for what was done lately. Continue from the first unchecked item.

## Each session

1. `npm test` must pass before and after your change.
2. For UI changes, run `npm run serve` and look at the page at phone width (390 px) and desktop width, in light and dark.
3. Server changes: run it locally if the toolchains are available (see `server/prepare-pico.sh`), and rely on the CI job that builds the Docker image and compiles Blink for every board.
4. Tick the roadmap item, then commit and push, with a commit message that says what was done and what is left or blocked.

## Rules

- Commits are authored as `Mohammad Siam <81872609+siammohammad10@users.noreply.github.com>`. No co-author or "generated with" lines.
- Plan before building anything new, and wait for Mohammad to say go.
- Never claim something works on hardware unless Mohammad tested it on a real board. Say what was tested and how.
- No fake data presented as real. Test models of bootloaders live in `tests/` only.
- The web app stays plain HTML, CSS and JavaScript modules with no build step, so GitHub Pages can serve `web/` directly.
- Protocol code (flashers, drivers) is written against a small interface so it can be tested with models: serial connections have `queue`, `write`, `setSignals`, `close`.
- Never put secrets in the build server's image or environment.
- Writing (README, UI text, commit messages) should be plain and natural, in sentence case.
