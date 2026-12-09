#!/bin/sh
# Remove what scripts/install.sh and scripts/setup.sh put on this Mac, after a typed yes.
#   sh scripts/uninstall.sh             # lists what it will remove, asks for a typed yes, then removes it; the keys get a yes of their own
#   sh scripts/uninstall.sh --dry-run   # only the list; nothing is changed
#
# What it removes, each only when it is there:
#   - this user's launch agents named com.ramen-agents.* (stopped first, then their files in ~/Library/LaunchAgents)
#   - ~/bots, ~/Projects/bot and ~/Projects/portal, each only if it is a git clone of ramen-agents
#   - SearXNG's clone, settings and data under ~/.local, and the link ~/.config/explorer
#   - last, with a second yes: the keys in ~/bots/common-data/keys (say no and they stay there)
# What it never touches: another program's launch agents, a folder that is not a ramen-agents clone, Homebrew, Python,
# Node.js, the Xcode tools, and the download caches the install made: the agents' browser in ~/Library/Caches/ms-playwright,
# ~/.npm, ~/Library/Caches/pip and ~/Library/Preferences/nextjs-nodejs (other programs may use them; the list says how
# to remove them by hand). It never uses sudo. With no terminal to ask at, it removes nothing.
set -u
. "$(dirname "$0")/read-only-guard.sh"     # the copy on the main branch is for reading: stop here
cd "$(dirname "$0")/.." || exit 1
ROOT=$(pwd -P)
DRY=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    *) echo "unknown option: $arg (use --dry-run or nothing)" >&2; exit 2 ;;
  esac
done
case "$(uname -s)" in Darwin) ;; *) echo "ramen-agents runs on macOS only for now (this is $(uname -s))." >&2; exit 1 ;; esac

# A folder belongs to the install only when one of its git remotes is the ramen-agents repository.
ours() { [ -d "$1/.git" ] && git -C "$1" remote -v 2>/dev/null | grep -q 'ramen-agents'; }

ours "$ROOT" || { echo "This folder ($ROOT) is not a clone of ramen-agents (no git remote names it): nothing removed. If you" >&2
                  echo "took its remote away, remove the install by hand: SETUP.md, under \"Removing it\", lists the steps." >&2; exit 1; }
[ "$ROOT" = "$(cd "$HOME/bots" 2>/dev/null && pwd -P)" ] \
  || { echo "Run it from ~/bots (this is $ROOT): the install lives there." >&2; exit 1; }

# The lists hold one path per line, so a path with a space in it (a home folder named "Jo Smith") stays one path.
NL='
'
each() {  # $1 = a list, $2 = the command run on each of its paths
  printf '%s' "$1" | while IFS= read -r item; do [ -n "$item" ] && "$2" "$item"; done
}
AGENTS="$HOME/Library/LaunchAgents"
UID_N=$(id -u)
plists=""
for p in "$AGENTS"/com.ramen-agents.*.plist; do [ -f "$p" ] && plists="$plists$p$NL"; done
folders=""
kept=""
for d in "$HOME/Projects/bot" "$HOME/Projects/portal"; do
  if ours "$d"; then folders="$folders$d$NL"; elif [ -e "$d" ]; then kept="$kept$d$NL"; fi
done
for d in "$HOME/.local/opt/searxng" "$HOME/.local/etc/searxng" "$HOME/.local/var/searxng"; do
  [ -e "$d" ] && folders="$folders$d$NL"
done
link=""
[ -L "$HOME/.config/explorer" ] && link="$HOME/.config/explorer"
KEYS="$ROOT/common-data/keys"
nkeys=0
[ -d "$KEYS" ] && nkeys=$(find "$KEYS" -type f | wc -l | tr -d ' ')

echo "ramen-agents uninstall"
echo
echo "This removes:"
if [ -n "$plists" ]; then
  show_agent() { echo "  launch agent  $(basename "$1" .plist)  (stopped, then its file removed)"; }
  each "$plists" show_agent
else echo "  launch agents: none"; fi
show_folder() {
  if [ "$1" = "$HOME/Projects/portal" ] && [ -d "$1/.data" ]; then
    echo "  folder        $1  (with Peek's boards in .data: copy that folder first if you want to keep them)"
  else echo "  folder        $1"; fi
}
each "$folders" show_folder
[ -n "$link" ] && echo "  link          $link"
echo "  folder        $ROOT  (all of it except common-data/keys: your answers, members' memory and logs go too)"
echo
echo "Then it asks again before removing the keys: $KEYS ($nkeys file(s))."
echo
echo "It leaves alone:"
show_kept() { echo "  $1  (not a clone of ramen-agents)"; }
each "$kept" show_kept
echo "  Homebrew, Python, Node.js and the Xcode tools"
[ -d "$HOME/Library/Caches/ms-playwright" ] && \
  echo "  $HOME/Library/Caches/ms-playwright  (the agents' browser; remove it by hand if nothing else uses it)"
for cache in "$HOME/.npm" "$HOME/Library/Caches/pip" "$HOME/Library/Preferences/nextjs-nodejs"; do
  [ -d "$cache" ] && echo "  $cache  (a download cache other programs may use; remove it by hand if you want it back: rm -rf \"$cache\")"
done

if [ "$DRY" = 1 ]; then echo; echo "Dry run: nothing was changed."; exit 0; fi
if [ ! -t 0 ]; then echo; echo "Nothing removed: run it in Terminal, where it can ask." >&2; exit 1; fi

echo
printf "Type yes to remove all of the above: "
IFS= read -r a || a=""
[ "$a" = "yes" ] || { echo "Nothing removed."; exit 0; }

cd "$HOME" || exit 1
drop_agent() {
  label=$(basename "$1" .plist)
  launchctl bootout "gui/$UID_N/$label" 2>/dev/null || true
  rm -f "$1" && echo "  removed  launch agent $label"
}
drop_folder() { rm -rf "$1" && echo "  removed  $1"; }
each "$plists" drop_agent
each "$folders" drop_folder
[ -n "$link" ] && rm -f "$link" && echo "  removed  $link"
for entry in "$ROOT"/* "$ROOT"/.[!.]* "$ROOT"/..?*; do
  [ -e "$entry" ] || [ -L "$entry" ] || continue
  [ "$entry" = "$ROOT/common-data" ] && continue
  rm -rf "$entry"
done
if [ -d "$ROOT/common-data" ]; then
  for entry in "$ROOT/common-data"/* "$ROOT/common-data"/.[!.]* "$ROOT/common-data"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    [ "$entry" = "$KEYS" ] && continue
    rm -rf "$entry"
  done
fi
echo "  removed  $ROOT, all but its keys"

echo
printf "Type yes to remove the keys too (%s file(s) in %s): " "$nkeys" "$KEYS"
IFS= read -r a || a=""
if [ "$a" = "yes" ]; then
  rm -rf "$ROOT" && echo "  removed  $ROOT and its keys"
else
  echo "  kept     $KEYS (remove it by hand when you no longer need the keys)"
fi
echo
echo "Done."
