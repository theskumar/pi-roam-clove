// The guard's reading of commands, and of clove's answer.
import assert from "node:assert/strict";
import { it } from "node:test";
import { parseCheck } from "../clove.ts";
import { refusal, worktreeAddFolders } from "../guard.ts";

const foldersOf = (command: string) => worktreeAddFolders(command, "/work/app", "/home/ann");
const ADD = "git worktree add ../x";

it("finds the folder a worktree is added from", () => {
	const cases: readonly (readonly [string, string])[] = [
		[ADD, "/work/app"],
		[`git fetch && ${ADD} -b x`, "/work/app"],
		[`GIT_TRACE=1 A='b c' ${ADD}`, "/work/app"],
		["git -c core.x=1 --no-pager worktree add ../x", "/work/app"],
		["git worktree \\\n  add ../x", "/work/app"],
		[`${ADD} 2>&1 | tail -5`, "/work/app"],
		[`cd ../other && ${ADD}`, "/work/other"],
		[`cd ../other 2>/dev/null && ${ADD}`, "/work/other"],
		[`cd ~/code/site; ${ADD}`, "/home/ann/code/site"],
		[`cd && ${ADD}`, "/home/ann"],
		[`cd "$HOME/my site" && ${ADD}`, "/home/ann/my site"],
		[`cd "$HOME"/site && ${ADD}`, "/home/ann/site"],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: a shell variable
		["cd ${HOME}/site && git worktree add ../x", "/home/ann/site"],
		[`cd -- /a && ${ADD}`, "/a"],
		[`cd -P /a && ${ADD}`, "/a"],
		[`cd /a\\ b && ${ADD}`, "/a b"],
		[`pushd /a && ${ADD}`, "/a"],
		[`R=/srv/repo; cd "$R" && ${ADD}`, "/srv/repo"],
		[`export R=/srv/repo\ncd $R/sub && ${ADD}`, "/srv/repo/sub"],
		[`cd "$(git rev-parse --show-toplevel)" && ${ADD}`, "/work/app"],
		['git -C "$(pwd)" worktree add ../x', "/work/app"],
		['git -C "$PWD" worktree add ../x', "/work/app"],
		["git -C /srv/repo worktree add ../x", "/srv/repo"],
		["git -C /a -C b worktree add ../x", "/a/b"],
		["git --git-dir=/a/.git worktree add ../x", "/a"],
		["git --git-dir /a/.git worktree add ../x", "/a"],
		["cd /srv && git -C repo worktree add ../x", "/srv/repo"],
		[`if true; then ${ADD}; fi`, "/work/app"],
		[`if ${ADD}; then echo ok; fi`, "/work/app"],
		[`! ${ADD}`, "/work/app"],
		[`{ ${ADD}; }`, "/work/app"],
		[`(cd /a && ${ADD})`, "/a"],
		[`(cd ../managed && ls); ${ADD}`, "/work/app"],
		[`for b in x y; do git worktree add ../$b $b; done`, "/work/app"],
		[`out=$(${ADD})`, "/work/app"],
		[`echo "made: $(${ADD})"`, "/work/app"],
		[`echo \`${ADD}\``, "/work/app"],
		[`cd ../managed | cat; ${ADD}`, "/work/app"],
		[`cd ../managed || exit; ${ADD}`, "/work/managed"],
		[`echo x | xargs -n 1 ${ADD}`, "/work/app"],
		[`echo $'it\\'s'; ${ADD}`, "/work/app"],
		[`time ${ADD}`, "/work/app"],
		[`command ${ADD}`, "/work/app"],
		[`env -u A B=c ${ADD}`, "/work/app"],
		[`timeout -k 5 30 ${ADD}`, "/work/app"],
		["/usr/bin/git worktree add ../x", "/work/app"],
		[`bash -lc "cd /a && ${ADD}"`, "/a"],
		[`cat > n.md <<'EOF'\ntext\nEOF\n${ADD}`, "/work/app"],
		[`cat <<-EOF\n\ttext\n\tEOF\n${ADD}`, "/work/app"],
		[`echo $((1 << 2))\n${ADD}`, "/work/app"],
		[`cat <<< text\n${ADD}`, "/work/app"],
		[`# it's a comment\n${ADD}`, "/work/app"],
	];
	for (const [command, folder] of cases) assert.deepEqual(foldersOf(command), [folder], command);
});

it("finds every worktree a command adds", () => {
	assert.deepEqual(foldersOf(`${ADD} && git -C ../managed worktree add ../y`), ["/work/app", "/work/managed"]);
});

it("passes commands that add no worktree", () => {
	for (const command of [
		"git worktree list",
		"git worktree remove ../x",
		"git worktree add --help",
		"git help worktree add",
		"command -v git worktree add",
		"clove new x",
		`echo ${ADD}`,
		`echo ok # ${ADD}`,
		"git commit -m 'Say when to use worktree add'",
		`git commit -m "one\n${ADD}\ntwo"`,
		`git commit -m "$(cat <<'EOF'\nIt's new:\n${ADD}\nEOF\n)"`,
		"git log -S 'x worktree add'",
		"git stash push -m 'x worktree add'",
		"rg 'foo|git worktree add' .",
		`cat > n.md <<'EOF'\nrun:\n${ADD}\nEOF`,
		`gh pr create --body "run:\n${ADD}"`,
	])
		assert.deepEqual(foldersOf(command), [], command);
});

it("passes a folder only the running shell knows", () => {
	for (const command of [`cd "$SOMEWHERE" && ${ADD}`, `cd "$(mktemp -d)" && ${ADD}`, `cd - && ${ADD}`])
		assert.deepEqual(foldersOf(command), [], command);
});

it("ends on broken and long commands", () => {
	for (const command of ["'", '"', "`", "$(", "((", "$((", "cat <<", "<<EOF\n", "\\", ">", "&>", "$", "${"])
		foldersOf(`git worktree add ${command}`);
	const started = performance.now();
	foldersOf(`;${"\n".repeat(200_000)}git worktree add x`);
	assert.ok(performance.now() - started < 1_000);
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
