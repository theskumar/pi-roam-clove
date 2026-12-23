# Clove

A [Pi Roam](https://pi.dev/roam) plugin that makes agents use [clove](https://clove.fast) for worktrees. Pi Roam doesn't
load Pi CLI extensions, so the one `clove agents install` writes has no effect there.

## Install

```sh
pi-roam plugin install git:github.com/theskumar/pi-roam-clove
```

Or on the Plugins page: **Add plugin**, `git:github.com/theskumar/pi-roam-clove`. Add `@v0.2.1` to stay on a version.

It needs `clove` on the `PATH` of the machine the agent works on. Tested with Pi Roam 1.10.0 and 1.11.0, and clove
0.1.34.

## What it does

In a repository clove manages:

- The agent's prompt says to run `clove new <branch> --json` instead of `git worktree add`.
- A `git worktree add` in bash is refused, with the clove commands to run instead. The repository is the one the command
  targets: `cd`, `git -C` and subshells are followed. Text that only mentions the command, such as a commit message,
  passes.

Other repositories are left alone. If clove is missing, fails or takes more than 3 seconds, nothing is blocked and the
prompt stays as it was. After a slow answer, clove isn't asked about that folder for a minute.

## Limits

- The guard reads the command's text. A script or a git alias gets past it, and so does a folder it can't know: a
  variable set elsewhere, or another command's output (`$(pwd)` and `$(git rev-parse --show-toplevel)` are known).
- It has no clove tools of its own and no PR alerts, which the Pi CLI extension has. Agents run the `clove` command.
- Worktrees that already exist stay as they are. `clove adopt` turns one into a clone.
- To turn it off, switch the plugin off on the Plugins page.

## Develop

The checks and tests need Node 26.15.1 or newer.

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

Keep `package-lock.json` committed: without it, installing from git fails where npm's `min-release-age` hides the newest
Pi Roam. Leave `engines` out of `package.json`: Pi Roam installs with the machine's Node, which `engine-strict` would hold
to it, and runs the plugin in its own.

## More plugins

Looking for more Pi Roam plugins? [Pi Roam Directory](https://github.com/exomoon0/pi-roam-directory) is a categorized
list of community plugins, this one included. Thanks to [@exomoon0](https://github.com/exomoon0) for keeping it.

## License

[MIT](LICENSE)
