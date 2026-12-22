// Asks clove, on the machine the agent works on, whether it manages the repository at a folder.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";

/** In seconds, as `exec` takes it. */
const TIMEOUT_S = 3;
const OUTPUT_MAX = 10_000;

/** `clove hook check`'s answer. */
export type CloveCheck = { readonly managed: boolean; readonly root: string };

/** How long a folder isn't asked about again after clove took too long there: every model request asks. */
const SLOW_MS = 60_000;

/** Asks clove about folders. */
export class Clove {
	/** Until when each folder where clove was slow isn't asked about, by its environment and path. */
	readonly #slow = new Map<string, number>();
	readonly #now: () => number;

	constructor(now: () => number = Date.now) {
		this.#now = now;
	}

	/**
	 * What clove says of `folder`; `undefined` when it can't say (not installed, too slow now or a moment ago, failed,
	 * no such folder). Throws only when `context` is cancelled.
	 */
	async check(env: ExecutionEnv, folder: string, context: Context): Promise<CloveCheck | undefined> {
		const key = `${env.id}\n${folder}`;
		if ((this.#slow.get(key) ?? 0) > this.#now()) return undefined;
		this.#slow.delete(key);
		let stdout = "";
		const ran = await env.exec(
			["clove", "hook", "check"],
			{
				cwd: folder,
				timeout: TIMEOUT_S,
				onOutput: (text, _context, { stream }) => {
					if (stream !== "stderr" && stdout.length < OUTPUT_MAX) stdout += text;
				},
			},
			context,
		);
		context.abortSignal?.throwIfAborted();
		if (ran.ok) return ran.value.exitCode === 0 ? parseCheck(stdout, folder) : undefined;
		if (ran.error.code === "timeout") this.#slow.set(key, this.#now() + SLOW_MS);
		return undefined;
	}
}

/** `stdout` of `clove hook check` in `folder`; `undefined` when it isn't an answer. */
export function parseCheck(stdout: string, folder: string): CloveCheck | undefined {
	try {
		const answer: unknown = JSON.parse(stdout);
		if (typeof answer !== "object" || answer === null || !("managed" in answer)) return undefined;
		const root = "root" in answer && typeof answer.root === "string" ? answer.root : folder;
		return { managed: answer.managed === true, root };
	} catch {
		return undefined;
	}
}
