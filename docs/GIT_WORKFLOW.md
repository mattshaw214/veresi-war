# Parallel Git Branches & Worktrees

Veresi War uses Git worktrees so multiple people or coding agents can work on separate branches simultaneously without switching checkouts or stepping on each other's files.

## Branch Model

- `main`: default integration branch on GitHub (`origin/main`); always kept clean and green (`npm test`).
- `feat/<name>` (or `side/<name>`): isolated feature branches checked out in sibling worktrees under `../veresi-war-worktrees/<name>`, pushed to GitHub for PRs or merged back locally.

## Quick Start

Create two parallel branches and work in both folders at the same time:

```bash
./scripts/worktree.sh new audio-overhaul
./scripts/worktree.sh new map-weather
```

This creates:
- `../veresi-war-worktrees/audio-overhaul` on branch `feat/audio-overhaul`
- `../veresi-war-worktrees/map-weather` on branch `feat/map-weather`

Each worktree has its own working directory and git index while sharing the same `.git` history and `node_modules` symlink, so `npm test` and local dev servers work immediately in each folder (use `PORT=8746 node server.mjs` to run multiple servers concurrently).

## List Active Parallel Worktrees

```bash
./scripts/worktree.sh list
```

## Merge Back & Clean Up

```bash
./scripts/worktree.sh merge audio-overhaul
./scripts/worktree.sh remove audio-overhaul
```

`merge` verifies the worktree is clean, runs `npm test` inside the worktree, merges `--no-ff` into `game/veresi-war` (fast-forwarding `main` when clean), and re-runs `npm test` on the merged result.
