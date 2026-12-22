// Asking clove, on a stand-in environment: what it is run with, and every way it gives no answer.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { Clove } from "../clove.ts";

const MANAGED = '{"managed":true,"root":"/r"}';

type Run = { readonly stdout?: string; readonly stderr?: string; readonly exitCode?: number; readonly error?: string };

/** An environment whose commands end as `run` says, and the calls made to it. */
function standIn(run: Run) {
	const calls: { command: unknown; cwd?: string; timeout?: number }[] = [];
	const env = {
		id: "here",
		exec: async (command: unknown, options: NonNullable<Parameters<ExecutionEnv["exec"]>[1]>) => {
			calls.push({ command, cwd: options.cwd, timeout: options.timeout });
			if (run.stderr) options.onOutput?.(run.stderr, BACKGROUND_CONTEXT, { stream: "stderr" } as never);
			if (run.stdout) options.onOutput?.(run.stdout, BACKGROUND_CONTEXT, { stream: "stdout" } as never);
			return run.error === undefined
				? { ok: true, value: { exitCode: run.exitCode ?? 0 } }
				: { ok: false, error: { code: run.error } };
		},
	} as unknown as ExecutionEnv;
	return { env, calls };
}

it("runs clove in the folder for at most 3 seconds, and reads its stdout only", async () => {
	const { env, calls } = standIn({ stdout: MANAGED, stderr: "a warning" });
	assert.deepEqual(await new Clove().check(env, "/r/sub", BACKGROUND_CONTEXT), { managed: true, root: "/r" });
	assert.deepEqual(calls, [{ command: ["clove", "hook", "check"], cwd: "/r/sub", timeout: 3 }]);
});

it("takes a failed run as no answer, whatever it printed", async () => {
	for (const run of [{ exitCode: 1 }, { error: "spawn_error" }, { error: "timeout" }])
		assert.equal(
			await new Clove().check(standIn({ stdout: MANAGED, ...run }).env, "/r", BACKGROUND_CONTEXT),
			undefined,
		);
});

it("leaves a folder where clove was slow alone for a minute, and only that one", async () => {
	let now = 0;
	const clove = new Clove(() => now);
	const { env, calls } = standIn({ error: "timeout" });
	await clove.check(env, "/r", BACKGROUND_CONTEXT);
	await clove.check(env, "/r", BACKGROUND_CONTEXT);
	assert.equal(calls.length, 1);
	await clove.check(env, "/other", BACKGROUND_CONTEXT);
	assert.equal(calls.length, 2);
	now = 60_001;
	await clove.check(env, "/r", BACKGROUND_CONTEXT);
	assert.equal(calls.length, 3);
});

it("passes a Stop on", async () => {
	const stopped = withAbortSignal(AbortSignal.abort(new Error("stopped")), BACKGROUND_CONTEXT);
	await assert.rejects(new Clove().check(standIn({ error: "aborted" }).env, "/r", stopped), /stopped/);
});
