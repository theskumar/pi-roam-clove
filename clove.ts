// Asks clove, on the machine the agent works on, whether it manages the repository at a folder.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";

/** In seconds, as `exec` takes it. */
const TIMEOUT_S = 3;
const OUTPUT_MAX = 10_000;

/** `clove hook check`'s answer. */
export type CloveCheck = { readonly managed: boolean; readonly root: string };

/** What clove says of `folder`; `undefined` when it can't say (not installed, too slow, failed, no such folder). */
export async function checkFolder(
	env: ExecutionEnv,
	folder: string,
	context: Context,
): Promise<CloveCheck | undefined> {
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
	if (!ran.ok || ran.value.exitCode !== 0) return undefined;
	return parseCheck(stdout, folder);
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
