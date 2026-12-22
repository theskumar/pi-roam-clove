// The guard's reading of commands, and of clove's answer.
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseCheck } from "../clove.ts";
import { refusal, worktreeAddFolder } from "../guard.ts";

const folderOf = (command: string) => worktreeAddFolder(command, "/work/app", "/home/ann");

it("finds the folder a worktree is added from", () => {
	const cases: readonly (readonly [string, string])[] = [
		["git worktree add ../x", "/work/app"],
		["git fetch && git worktree add ../x -b x", "/work/app"],
		["GIT_TRACE=1 git worktree add ../x", "/work/app"],
		["cd ../other && git worktree add ../x", "/work/other"],
		["cd ~/code/site; git worktree add ../x", "/home/ann/code/site"],
		['cd "$HOME/my site" && git worktree add ../x', "/home/ann/my site"],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: a shell variable
		["cd ${HOME}/site && git worktree add ../x", "/home/ann/site"],
		["git -C /srv/repo worktree add ../x", "/srv/repo"],
		["cd /srv && git -C repo worktree add ../x", "/srv/repo"],
		["if true; then git worktree add ../x; fi", "/work/app"],
	];
	for (const [command, folder] of cases) assert.equal(folderOf(command), folder, command);
});

it("passes commands that add no worktree", () => {
	for (const command of ["git worktree list", "git worktree remove ../x", "echo git worktree add", "clove new x"])
		assert.equal(folderOf(command), undefined, command);
});

it("names the repository in the refusal, quoted for the shell", () => {
	assert.match(refusal("/work/my app"), /clove -C '\/work\/my app' new <branch>/);
	assert.ok(refusal("/it's").includes(`-C '/it'\\''s' new`));
});

it("reads clove's answer, and takes anything else as none", () => {
	assert.deepEqual(parseCheck('{"managed":true,"root":"/r"}\n', "/r/sub"), { managed: true, root: "/r" });
	assert.deepEqual(parseCheck('{"managed":false}', "/r"), { managed: false, root: "/r" });
	for (const text of ["", "oops", "null", "{}"]) assert.equal(parseCheck(text, "/r"), undefined, text);
});
