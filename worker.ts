// The plugin on a session's worker, in every conversation: a prompt section that points the agent to clove where clove
// manages the repository, and a gate that refuses `git worktree add` there. Both fail open: without an answer from
// clove, nothing is blocked, and the prompt stays as it was.
import { type Context, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	defineExtension,
	type ExecutionEnv,
	hook,
	section,
	ToolTask,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, shownText } from "@earendil-works/pi-roam/v1/worker/harness";
import { Clove } from "./clove.ts";
import { refusal, worktreeAddFolders } from "./guard.ts";
import { clovePlugin } from "./plugin.ts";

/** The coding tools' bash, the same name in a script's nested calls. */
const BASH = "bash";
/** The prompt section's key, its tag. */
const SECTION = "clove";

export const MANAGED_HINT =
	"This repository is managed by clove. For a separate checkout (a new branch, a PR to review, parallel work) run " +
	"`clove new <branch> --json` instead of `git worktree add`, and work in the path it prints. Run `clove guide` for " +
	"the other commands.";

/** Where a conversation works now, `undefined` for nowhere. */
type EnvOf = (conversation: ConversationId, context: Context) => Promise<ExecutionEnv | undefined>;

export default defineFacet((host) => {
	// The gate reads the open harness: a registry is read from an object's `self`.
	contribute(host, clovePlugin.id("agent"), (part) => {
		const harness = part.registry(SessionHarness);
		const envOf: EnvOf = async (conversation, context) => {
			const open = harness.value;
			const location = await open?.location(conversationKey(conversation), context);
			return location === undefined ? undefined : open?.env(location, context);
		};
		const clove = new Clove();
		part.contribute(HarnessPlugins, [
			defineExtension({ name: clovePlugin.id("agent"), sections: [hint(clove)], hooks: [gate(clove, envOf)] }),
		]);
	});
});

/**
 * The section: the hint in a managed repository. Without an answer it stays as shown last, for the prompt cache, unless
 * the conversation moved to another folder since.
 */
function hint(clove: Clove) {
	/** The folder each conversation's last answer was about. */
	const answered = new Map<ConversationId, string>();
	return section(SECTION, async ({ conversationId, env, shown }, context) => {
		if (env === undefined) return shownText(shown, SECTION);
		const folder = `${env.id}\n${env.cwd}`;
		try {
			const check = await clove.check(env, env.cwd, context);
			if (check !== undefined) {
				answered.set(conversationId, folder);
				return check.managed ? MANAGED_HINT : undefined;
			}
		} catch {
			context.abortSignal?.throwIfAborted();
		}
		return (answered.get(conversationId) ?? folder) === folder ? shownText(shown, SECTION) : undefined;
	});
}

/** The gate on bash. It catches its own failures: Durable blocks a call whose gate throws. */
function gate(clove: Clove, envOf: EnvOf) {
	return hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			const { command } = call.arguments;
			// Only a command that may add a worktree costs anything more.
			if (call.name !== BASH || typeof command !== "string" || !command.includes("worktree")) return undefined;
			try {
				const env = await envOf(api.conversationId, context);
				if (env === undefined) return undefined;
				const home = await env.absolutePath("~", context);
				for (const folder of worktreeAddFolders(command, env.cwd, home.ok ? home.value : "/")) {
					const check = await clove.check(env, folder, context);
					if (check?.managed) return { block: refusal(check.root) };
				}
			} catch {
				context.abortSignal?.throwIfAborted();
			}
			return undefined;
		},
	});
}
