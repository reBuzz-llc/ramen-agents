#!/bin/sh
# The one-line quickstart: from a fresh clone of the engine branch,
#
#   git clone -b engine https://github.com/reBuzz-llc/ramen-agents ramen-engine && sh ramen-engine/scripts/demo.sh
#
# finds a Python 3.11 or newer, makes .venv inside this folder, installs the engine there and runs `bot demo`: a
# throwaway fake bot on the bundled fake web, with no key, no account and no network. Everything it writes stays
# inside this folder; deleting the clone (`rm -rf ramen-engine`) undoes it all. It never uses sudo, never installs Python, never edits a
# shell profile or PATH, and makes no network call of its own (pip reaches the package index the first time only).
# Run it again any time: the second run skips the install.
set -u

cd "$(dirname "$0")/.." || exit 1
here=$(pwd -P)
# This folder in quotes, as the lines below print it for you to paste: without them a space in its path splits the command, and a
# pasted `rm -rf` would remove another folder.
rest=$here quoted=
while :; do
    case $rest in
    *\'*) quoted="$quoted${rest%%\'*}'\\''" rest=${rest#*\'} ;;
    *) quoted="'$quoted$rest'"; break ;;
    esac
done

say() { printf '%s\n' "$*"; }
stop() { printf 'ramen demo: %s\n' "$*" >&2; exit 1; }

# 1. A Python 3.11 or newer, newest name first.
py=""
for name in python3.14 python3.13 python3.12 python3.11 python3; do
    if command -v "$name" >/dev/null 2>&1 &&
        "$name" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' >/dev/null 2>&1; then
        py=$name
        break
    fi
done
if [ -z "$py" ]; then
    found=$(python3 -c 'import sys; print("%d.%d" % sys.version_info[:2])' 2>/dev/null || true)
    stop "needs Python 3.11 or newer${found:+ (python3 here is $found)}. Install one from python.org or your package manager (macOS: brew install python@3.12; Ubuntu: sudo apt install python3.12), then run: sh $quoted/scripts/demo.sh"
fi

# 2. A venv inside this folder.
if [ ! -x .venv/bin/python ]; then
    say "ramen demo: making .venv in $here with $py"
    if ! "$py" -m venv --clear .venv >/dev/null 2>&1; then
        rm -rf .venv
        stop "$py cannot make a venv. On Debian or Ubuntu install the venv package (sudo apt install python3-venv, or python3.12-venv), then run: sh $quoted/scripts/demo.sh"
    fi
fi

# 3. The engine, installed once (editable, so the code stays in this folder).
if [ ! -x .venv/bin/bot ] || ! .venv/bin/bot --version >/dev/null 2>&1; then
    say "ramen demo: installing the engine into .venv (the first time only; pip downloads its packages)"
    if command -v uv >/dev/null 2>&1; then
        uv pip install --quiet --python .venv/bin/python -e . || stop "the install failed. pip needs the internet the first time: check the connection, then run: sh $quoted/scripts/demo.sh"
    else
        .venv/bin/python -m pip install --quiet --disable-pip-version-check -e . || stop "the install failed. pip needs the internet the first time: check the connection, then run: sh $quoted/scripts/demo.sh"
    fi
fi

# 4. The demo: a throwaway bot in a temp folder, removed when it ends.
.venv/bin/bot demo || exit $?
say ""
say "Run it again: sh $quoted/scripts/demo.sh"
say "Remove what it installed: rm -rf $quoted/.venv (and the folder itself, if you cloned it just for this)"
