// The guard's reading of a shell command, ported from the clove-guard extension for the Pi CLI: does it run
// `git worktree add`, and in which folder. It is a reminder for agents, not a security boundary: an alias, a script
// or a variable gets past it.
import { posix } from "node:path";

/** `git ... worktree add` at the start of a shell segment. */
const WORKTREE_ADD =
	/(?:^|\n|[;&|]{1,2}|\$\(|\(|\b(?:then|do|else)\s)\s*(?:\w+=\S*\s+)*git\b([^\n;&|]*?)\sworktree\s+add\b/;
const CD = /(?:^|\n|[;&|]{1,2}|\(|\b(?:then|do|else)\s)\s*cd\s+("[^"]*"|'[^']*'|[^\s;&|)]+)/g;
const DASH_C = /(?:^|\s)-C\s+("[^"]*"|'[^']*'|\S+)/;

/**
 * The folder whose repository a `git worktree add` in `command` targets: `cwd`, moved by each `cd` before it, then by
 * `git -C`. `undefined` when the command adds no worktree.
 */
export function worktreeAddFolder(command: string, cwd: string, home: string): string | undefined {
	const add = WORKTREE_ADD.exec(command);
	if (add === null) return undefined;
	let folder = cwd;
	for (const cd of command.slice(0, add.index + 1).matchAll(CD)) folder = expand(cd[1]!, folder, home);
	const dashC = DASH_C.exec(add[1]!);
	return dashC === null ? folder : expand(dashC[1]!, folder, home);
}

/** Shell word `word` as a full path, from folder `from`. */
function expand(word: string, from: string, home: string): string {
	const bare = word.replace(/^["']|["']$/g, "");
	const path = bare.replace(/^~(?=\/|$)/, () => home).replace(/^\$(?:HOME|\{HOME\})(?=\/|$)/, () => home);
	return posix.resolve(from, path);
}

/** What the agent is told instead of running the command, for the repository at `root`. */
export function refusal(root: string): string {
	const at = `'${root.replaceAll("'", `'\\''`)}'`;
	return [
		`Blocked \`git worktree add\`: ${root} is managed by clove. Run one of these instead:`,
		`  clove -C ${at} new <branch> [--base <ref>] --json`,
		`  clove -C ${at} new --detach --base <ref> --json   (no branch, e.g. to review a commit)`,
		"It prints the clone's path; work there, and `clove rm <name>` when done. Run `clove guide` for the rest.",
		"If clove can't do what you need, ask the user.",
	].join("\n");
}
