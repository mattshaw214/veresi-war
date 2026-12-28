#!/usr/bin/env bash
set -euo pipefail

# Manage isolated git worktrees so multiple branches can be developed and tested in parallel.
# Usage:
#   ./scripts/worktree.sh new <name> [base-branch]    Create branch feat/<name> in ../veresi-war-worktrees/<name>
#   ./scripts/worktree.sh list                        List all active worktrees and branch states
#   ./scripts/worktree.sh merge <name> [target]       Run tests in worktree, merge into target (default: game/veresi-war)
#   ./scripts/worktree.sh remove <name> [--force]     Remove worktree and delete merged branch

ROOT="$(git rev-parse --show-toplevel)"
PARENT="$(dirname "$ROOT")"
WT_BASE="$PARENT/veresi-war-worktrees"

cmd="${1:-help}"
shift || true

slug_of() {
  printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9._-]+/-/g; s/^-+//; s/-+$//'
}

case "$cmd" in
  new)
    raw="${1:?Usage: $0 new <name> [base-branch]}"
    base="${2:-$(git -C "$ROOT" symbolic-ref --short HEAD 2>/dev/null || echo game/veresi-war)}"
    slug="$(slug_of "$raw")"
    branch="feat/$slug"
    dir="$WT_BASE/$slug"
    mkdir -p "$WT_BASE"
    if [ -e "$dir" ]; then
      echo "Worktree already exists: $dir" >&2
      exit 1
    fi
    if git -C "$ROOT" show-ref --verify --quiet "refs/heads/$branch"; then
      git -C "$ROOT" worktree add "$dir" "$branch"
    else
      git -C "$ROOT" worktree add -b "$branch" "$dir" "$base"
    fi
    # Share installed node_modules via symlink when not already present so npm test works immediately
    if [ -d "$ROOT/node_modules" ] && [ ! -e "$dir/node_modules" ]; then
      ln -s "$ROOT/node_modules" "$dir/node_modules"
    fi
    echo "Ready: $dir (branch: $branch, base: $base)"
    ;;

  list)
    git -C "$ROOT" worktree list
    ;;

  merge)
    raw="${1:?Usage: $0 merge <name> [target-branch]}"
    target="${2:-game/veresi-war}"
    slug="$(slug_of "$raw")"
    branch="feat/$slug"
    dir="$WT_BASE/$slug"
    if [ -d "$dir" ]; then
      if [ -n "$(git -C "$dir" status --porcelain)" ]; then
        echo "Uncommitted changes in $dir — commit or stash before merging." >&2
        exit 1
      fi
      echo "Running tests in $dir..."
      (cd "$dir" && npm test)
    fi
    cur="$(git -C "$ROOT" symbolic-ref --short HEAD)"
    if [ "$cur" != "$target" ]; then
      git -C "$ROOT" checkout "$target"
    fi
    if [ -n "$(git -C "$ROOT" status --porcelain)" ]; then
      echo "Main checkout $ROOT has uncommitted changes — clean it before merging." >&2
      exit 1
    fi
    git -C "$ROOT" merge --no-ff "$branch" -m "Merge $branch into $target"
    if [ "$target" = "game/veresi-war" ] && git -C "$ROOT" show-ref --verify --quiet refs/heads/main; then
      if git -C "$ROOT" merge-base --is-ancestor main game/veresi-war; then
        git -C "$ROOT" branch -f main game/veresi-war
      fi
    fi
    echo "Running post-merge tests in $ROOT..."
    (cd "$ROOT" && npm test)
    echo "Merged $branch into $target."
    ;;

  remove)
    raw="${1:?Usage: $0 remove <name> [--force]}"
    flag="${2:-}"
    slug="$(slug_of "$raw")"
    branch="feat/$slug"
    dir="$WT_BASE/$slug"
    if [ -d "$dir" ]; then
      if [ -L "$dir/node_modules" ]; then
        rm "$dir/node_modules"
      fi
      if [ "$flag" = "--force" ]; then
        git -C "$ROOT" worktree remove --force "$dir"
      else
        git -C "$ROOT" worktree remove "$dir"
      fi
    fi
    if git -C "$ROOT" show-ref --verify --quiet "refs/heads/$branch"; then
      if [ "$flag" = "--force" ]; then
        git -C "$ROOT" branch -D "$branch"
      else
        git -C "$ROOT" branch -d "$branch"
      fi
    fi
    echo "Removed worktree and branch for $slug."
    ;;

  *)
    cat <<EOF
Veresi War Parallel Git Worktree Helper

Commands:
  $0 new <name> [base-branch]   Create a fresh parallel worktree at ../veresi-war-worktrees/<name>
  $0 list                       List all active worktrees
  $0 merge <name> [target]      Test in worktree, merge feat/<name> into target (default: game/veresi-war)
  $0 remove <name> [--force]    Remove worktree directory and delete feat/<name> branch
EOF
    ;;
esac
