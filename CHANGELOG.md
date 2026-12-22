# Changelog

## [0.2.1]

### Fixed

- Installing works with npm's `engine-strict` set and a Node older than 26.15.1. The plugin runs in Pi Roam's own Node.

## [0.2.0]

### Changed

- The guard reads commands as a shell does, instead of matching their text.
- After clove takes too long in a folder, it isn't asked about that folder for a minute.

### Fixed

- Commit messages, heredocs, searches and `--help` that mention `git worktree add` are no longer refused.
- `if git worktree add`, `{ …; }`, `time`, `command`, `env`, `timeout`, `/usr/bin/git`, line continuations,
  `cd "$(git rev-parse --show-toplevel)"` and the second `git worktree add` of a command no longer get through.
- A `cd` in a subshell no longer counts after it.
- The prompt drops the clove hint when a conversation moves to a folder clove can't answer for.
- Installing from git no longer fails on npm's `min-release-age`.

### Added

- The MIT license.

## [0.1.0]

First version: a prompt section that points agents to clove, and a guard on `git worktree add`, in repositories clove
manages.
