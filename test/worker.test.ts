// The section and the gate with an agent on a faux model, and a stand-in `clove` on PATH that manages folders holding
// a `.managed` file and fails in folders holding a `.broken` one.
import assert from "node:assert/strict";
import { chmod, copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** The plugin's own files: the test server takes no plugin whose folder holds others, as `node_modules` here does. */
const FILES = ["plugin.json", "package.json", "plugin.ts", "worker.ts", "clove.ts", "guard.ts"];
const PATH = process.env.PATH;
const CLOVE = `#!/bin/sh
[ -e .broken ] && printf '{"managed":true,"root":"/"}' && exit 1
[ -e .managed ] && printf '{"managed":true,"root":"%s"}' "$PWD" || printf '{"managed":false}'
`;

let own: string;
/** The copy of the plugin under test. */
let plugin: string;
let t: TestServer;
let h: TestHarness | undefined;

beforeEach(async () => {
	own = await realpath(await mkdtemp(join(tmpdir(), "clove-")));
	for (const folder of ["plugin", "bin", "managed", "plain", "broken"]) await mkdir(join(own, folder));
	plugin = join(own, "plugin");
	for (const file of FILES) await copyFile(join(ROOT, file), join(plugin, file));
	await writeFile(join(own, "managed/.managed"), "");
	await writeFile(join(own, "broken/.broken"), "");
	await writeFile(join(own, "bin/clove"), CLOVE);
	await chmod(join(own, "bin/clove"), 0o755);
	process.env.PATH = `${join(own, "bin")}${delimiter}${PATH}`;
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
});

afterEach(async () => {
	process.env.PATH = PATH;
	try {
		await h?.close(context);
	} finally {
		h = undefined;
		await t?.close(context);
		await rm(own, { recursive: true, force: true });
	}
});

/** The agent working in `folder`, asked to run `command`: what it was answered, and the clove section it got. */
const run = (folder: string, command: string) => call(folder, fauxToolCall("bash", { command }));

/** The agent working in `folder`, making `toolCall`. */
async function call(folder: string, toolCall: ReturnType<typeof fauxToolCall>) {
	const machine = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		return (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
	}, context);
	h = await testHarness(
		t,
		{
			plugins: [plugin, builtInPlugin("environments"), builtInPlugin("tools")],
			location: { machine, folder: ids.folder(join(own, folder)) },
		},
		context,
	);
	h.respond([fauxAssistantMessage([toolCall], { stopReason: "toolUse" }), fauxAssistantMessage([fauxText("Done.")])]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	return { result: h.results()[0]!, section: h.sections().get("clove") };
}

// `git worktree add` in these folders, which are no repositories, fails in git itself when it is let through.

it("points to clove and refuses git worktree add in a managed repository", async () => {
	const { result, section } = await run("managed", "git worktree add ../x");
	assert.match(section ?? "", /managed by clove/);
	assert.equal(result.isError, true);
	assert.match(result.text, /Blocked `git worktree add`/);
	assert.ok(result.text.includes(join(own, "managed")));
});

it("leaves other commands alone in a managed repository", async () => {
	assert.match((await run("managed", "echo hello")).result.text, /hello/);
});

it("refuses by the repository the command targets, not the one worked in", async () => {
	const { result, section } = await run("plain", "cd ../managed && git worktree add ../x");
	assert.equal(section, undefined);
	assert.match(result.text, /Blocked `git worktree add`/);
});

for (const folder of ["plain", "broken"])
	it(`says and blocks nothing where clove's answer is ${folder}`, async () => {
		const { result, section } = await run(folder, "git worktree add ../x");
		assert.equal(section, undefined);
		assert.doesNotMatch(result.text, /Blocked/);
		assert.match(result.text, /not a git repository/);
	});

it("says and blocks nothing without clove", async () => {
	process.env.PATH = "/usr/bin:/bin";
	const { result, section } = await run("managed", "git worktree add ../x");
	assert.equal(section, undefined);
	assert.match(result.text, /not a git repository/);
});

it("refuses a call a script makes", async () => {
	const code = 'return await tools.bash({ command: "git worktree add ../x" });';
	assert.match((await call("managed", fauxToolCall("codemode", { code }))).result.text, /Blocked `git worktree add`/);
});

it("runs a command that only mentions git worktree add", async () => {
	assert.match((await run("managed", "echo 'use git worktree add'")).result.text, /^use git worktree add/);
});

it("keeps the hint while clove can't answer", async () => {
	await run("managed", "echo hello");
	await writeFile(join(own, "managed/.broken"), "");
	h!.respond([fauxAssistantMessage([fauxText("Still here.")])]);
	await h!.ask("Again.", context);
	assert.match(h!.sections().get("clove") ?? "", /managed by clove/);
});
