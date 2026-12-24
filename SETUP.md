# Setup on a new Mac

Three commands, then watch the first day. Everything here is free and needs no account except the one model key you
choose (one is enough). macOS only for now: the agents are kept alive by launch agents.

## 1. Clone this branch to `~/bots`

```sh
git clone -b fleet -o starter https://github.com/reBuzz-llc/ramen-agents ~/bots
cd ~/bots
```

The folder must be `~/bots`. The clone names the starter `starter`, not `origin`, so nothing of yours can be pushed back
into it by accident.

## 2. Install

```sh
sh scripts/install.sh
```

It checks and installs, in order, one line per step: the Xcode command line tools and Homebrew (it stops and prints
the one command to run when one is missing), Python 3.11+ and Node.js 22.12+ (Peek needs it), the engine (cloned to `~/Projects/bot`,
with its Python environment and the agents' browser), this folder's private keys folder and the board's own keys, the
keyless search engine (SearXNG) and the dashboard. Run it again any time: a step that is done says `ok` and changes
nothing. It never asks for a key, never signs in to anything and never edits a tracked file.

## 3. Your family

```sh
sh scripts/setup.sh
```

A few questions: your company's name, what you sell, who buys it, where they are, your name for the sign-off, your
own domain and, if you like, your direction for the agents in one sentence. The answers go to
`common-data/local/family.toml`, which git ignores, so updating never touches them. Every card reads them.

Then it offers to add a free model key (`sh scripts/add-key.sh zai` says where the key is made, reads it without
showing it and tests it), asks which optional members to start, starts the family, sets up Peek, the team's board, at http://127.0.0.1:3100
(it asks you to type yes; without a terminal it names the command, `sh scripts/peek.sh setup`) and opens the dashboard
at http://127.0.0.1:3000.

Run it again to change an answer (the current one is the default), or use the dashboard's first-run page
(http://127.0.0.1:3000/setup). For an AI coding agent or a second Mac: write the file and run
`sh scripts/setup.sh --answers <file>`; `--no-start` saves the answers without starting anything.

The file is a `family.toml`. It needs `[company]` `name`, `sells` and `buyers`, and `[target]` `market`; the rest is
optional ([docs/your-family.md](docs/your-family.md) lists every key). For example:

```toml
[company]
name = "Test Co"
sells = "test widgets"
buyers = "test buyers"
place = "Testville"

[target]
market = "Testville"
segment = "small businesses"
trades = "test buyers"
```

## 4. Watch the first day

On the dashboard each member sits at its desk with a screen showing what it is doing. Within the hour Lead Gen lists
its first leads on the Leads board, in Peek (http://127.0.0.1:3100/leads). A refused action is the fence working. Across our own family about 1 in 3 were refused in a week of December 2026;
the Work plan page shows each member's share against our target of under 20%. Stop a member with its Stop button; the
others are told and plan around it.

`sh scripts/check-setup.sh` (or `python3 scripts/setup-check.py`) says what is still missing, one line each, and where
to get it.

## Optional

- **More model keys:** `sh scripts/add-key.sh groq` (or `zai`, `openrouter`). More
  keys mean more fallbacks when one provider is busy. Limits and what was measured: [docs/free-tiers.md](docs/free-tiers.md).
- **Email checks before a lead is listed:** `sh scripts/add-key.sh quickemailverification` (and `sniffmail`).
- **A local model, if you want one (not needed):** install [Ollama](https://ollama.com/download), `ollama pull qwen2.5:7b`, and set
  `fallback_provider = "ollama"` under `[model]` in `common-data/configs/local.toml`.
- **More of your own words:** your answers cover who you are; to say more (case studies, rates, a "What we have"
  page), drop text files in `the-ceo/raw/`. To change a setting, put it in `<member>/config.local.toml` or
  `common-data/configs/local.toml` (both git-ignored; the value there wins). See [docs/your-family.md](docs/your-family.md).
- **Reach it from your phone or another computer:** [docs/remote-access.md](docs/remote-access.md).
- **Peek, the team's board:** [docs/peek.md](docs/peek.md). A hosted portal for a team in several places instead:
  [docs/advanced.md](docs/advanced.md).

## Updating

```sh
sh scripts/update.sh
```

It pulls both folders, first moving any edit you made to a tracked file into the git-ignored overlays (so the pull
never meets a conflict), then reinstalls what changed, restarts the dashboard and your members and runs the setup
check. It prints everything it moved.

On a checkout from before `update.sh` existed, run it once from the starter:
`cd ~/bots && git fetch starter && git show starter/fleet:scripts/update.sh | sh`.

## Removing it

See the list first. This removes nothing:

```sh
cd ~/bots && sh scripts/uninstall.sh --dry-run
```

Then remove it. It asks for "yes", then once more before the keys:

```sh
cd ~/bots && sh scripts/uninstall.sh
```

It stops this Mac's `com.ramen-agents.*` launch agents and removes them, then `~/bots`, `~/Projects/bot`,
`~/Projects/portal` (each only if it is a clone of ramen-agents), SearXNG under `~/.local` and the link
`~/.config/explorer`. Peek's boards in `~/Projects/portal/.data/` go with it: copy them first to keep them. It never
uses sudo and leaves Homebrew, Python, Node.js, the Xcode tools and the download caches the install made
(the agents' browser in `~/Library/Caches/ms-playwright`, `~/.npm`, `~/Library/Caches/pip` and
`~/Library/Preferences/nextjs-nodejs`) where they are: other programs may use them, so remove them by hand if you
want that space back.

If the script refuses because `~/bots` no longer names ramen-agents in a git remote, remove it by hand: for each member,
`~/Projects/bot/.venv/bin/bot --config ~/bots/<member>/config.toml uninstall`; then `launchctl bootout gui/$(id -u)/<label>`
for each `com.ramen-agents.*` file in `~/Library/LaunchAgents` and delete those files; then delete `~/bots`,
`~/Projects/bot`, `~/Projects/portal`, `~/.local/opt/searxng`, `~/.local/etc/searxng`, `~/.local/var/searxng` and the link
`~/.config/explorer`.

## Your own git remotes

Once the family is yours, give each folder its own private repository:

```sh
cd ~/bots && git remote add origin <your private fleet repository> && git push -u origin fleet
cd ~/Projects/bot && git remote add origin <your private engine repository> && git push -u origin engine
```

`sh scripts/push-all.sh` then pushes both, and `sh scripts/update.sh` still takes improvements from `starter`.

Not in git, so back them up yourself: `common-data/keys/`, `common-data/local/` (your answers and overlays),
Peek's data in `~/Projects/portal/.data/` (the boards; `sh scripts/update.sh` also keeps the newest three copies in
`common-data/peek/backups/`), `common-data/local-board.sqlite3` if you still use the dashboard's board, each member's
`workspace/` (its memory) and `the-ceo/raw/`.
