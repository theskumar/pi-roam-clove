# Clove

Makes agents in Pi Roam use [clove](https://clove.fast) for worktrees. Pi Roam doesn't load Pi CLI extensions, so the
one `clove agents install` writes has no effect there.

In a repository clove manages:

- The agent's prompt says to run `clove new <branch> --json` instead of `git worktree add`.
- A `git worktree add` in bash is refused, with the clove commands to run instead. The repository is the one the command
  targets: `cd` and `git -C` are followed.

Other repositories are left alone. If clove is missing, fails or takes more than 3 seconds, nothing is said or blocked.

## Install

On the Plugins page, **Add plugin**: `git:github.com/theskumar/pi-roam-clove`. It needs `clove` on the `PATH` of the
machine the agent works on.

If installing its dependencies fails, check npm's `min-release-age`: it hides a Pi Roam release newer than that many
days. Wait, or clone this repository, run `npm install --ignore-scripts --min-release-age=0` in it and add the folder
as the plugin instead.

## Limits

- The guard reads the command's text. An alias, a script or a folder in a variable (other than `$HOME`) gets past it.
- It has no clove tools of its own and no PR alerts, which the Pi CLI extension has. Agents run the `clove` command.
- Worktrees that already exist stay as they are. `clove adopt` turns one into a clone.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```
