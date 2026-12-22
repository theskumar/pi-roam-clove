// The guard's reading of a shell command: does it run `git worktree add`, and in which folders. It reads the command as
// a shell does (quotes, heredocs, comments, subshells, substitutions), so text that only mentions the command passes.
// It is a reminder for agents, not a security boundary: a script or a git alias gets past it, and so does a folder it
// can't know (a variable set elsewhere, another command's output).
import { posix } from "node:path";

/** Stands in a word for text only the running shell knows. */
const UNKNOWN = "\0";

/** What a place in the command knows: its folder (`undefined`: can't be known) and the variables set before it. */
type Scope = { folder: string | undefined; readonly vars: Map<string, string> };

/** Words that may stand before a command. */
const KEYWORDS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "}"]);
/** Programs that run the command after them, each with its options that take a value. */
const WRAPPERS: ReadonlyMap<string, readonly string[]> = new Map([
	["command", []],
	["builtin", []],
	["exec", ["-a"]],
	["nohup", []],
	["time", []],
	["env", ["-u", "--unset"]],
	["nice", ["-n", "--adjustment"]],
	["sudo", ["-u", "--user", "-g", "--group"]],
	["xargs", ["-I", "-n", "-P", "-L", "-d", "-s", "-E", "-a"]],
	["timeout", ["-k", "--kill-after", "-s", "--signal"]],
]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);
/** Git's own options that take the next word as their value. */
const GIT_VALUES = new Set(["-c", "--work-tree", "--namespace", "--config-env", "--attr-source", "--super-prefix"]);
const ASSIGNMENT = /^([A-Za-z_]\w*)(\+?)=/;
/** Substitutions that print the folder they run in, or its repository's root. */
const HERE = /^\s*(?:pwd|git\s+rev-parse\s+--show-toplevel)\s*(?:2>\s*\/dev\/null\s*)?$/;

/** The folders whose repositories the `git worktree add`s in `command` target, run in `cwd`; none when it has none. */
export function worktreeAddFolders(command: string, cwd: string, home: string): readonly string[] {
	if (!command.includes("worktree")) return [];
	const reader = new Reader(home);
	reader.read(command, { folder: cwd, vars: new Map() });
	return [...reader.found];
}

class Reader {
	readonly found = new Set<string>();
	readonly #home: string;

	constructor(home: string) {
		this.#home = home;
	}

	/** Reads `src` from `at`, up to the `)` closing it when `nested`; answers where it stopped. */
	read(src: string, scope: Scope, at = 0, nested = false): number {
		let words: string[] = [];
		let word: string | undefined;
		let redirect = false;
		let heredocs: { readonly end: string; readonly tabs: boolean }[] = [];
		let heredoc: { readonly tabs: boolean } | undefined;
		const endWord = () => {
			if (word === undefined) return;
			if (heredoc !== undefined) heredocs.push({ end: word, tabs: heredoc.tabs });
			else if (!redirect) words.push(word);
			word = undefined;
			redirect = false;
			heredoc = undefined;
		};
		let piped = false;
		const endCommand = (pipes = false) => {
			endWord();
			redirect = false;
			if (words.length === 0) return;
			const { folder } = scope;
			this.#run(words, scope);
			// Each command of a pipeline runs in a subshell of its own.
			if (pipes || piped) scope.folder = folder;
			piped = pipes;
			words = [];
		};
		let i = at;
		while (i < src.length) {
			const c = src[i]!;
			if (c === "\\") {
				if (src[i + 1] !== "\n") word = (word ?? "") + (src[i + 1] ?? "");
				i += 2;
			} else if (c === "'") {
				const end = indexOr(src, "'", i + 1);
				word = (word ?? "") + src.slice(i + 1, end);
				i = end + 1;
			} else if (c === '"') {
				word ??= "";
				i++;
				while (i < src.length && src[i] !== '"') {
					if (src[i] === "\\") {
						const next = src[i + 1] ?? "";
						if (next !== "\n") word += '"\\$`'.includes(next) ? next : `\\${next}`;
						i += 2;
					} else if (src[i] === "$" || src[i] === "`") {
						const [text, after] = this.#expand(src, i, scope);
						word += text;
						i = after;
					} else word += src[i++]!;
				}
				i++;
			} else if ((c === "<" || c === ">") && src[i + 1] === "(") {
				i = this.read(src, inner(scope), i + 2, true);
				word = (word ?? "") + UNKNOWN;
			} else if (c === "$" && src[i + 1] === "'") {
				// `$'…'`, where a backslash escapes: only its end matters here.
				const start = i + 2;
				for (i = start; i < src.length && src[i] !== "'"; i++) if (src[i] === "\\") i++;
				word = (word ?? "") + src.slice(start, i++);
			} else if (c === "$" || c === "`") {
				const [text, after] = this.#expand(src, i, scope);
				word = (word ?? "") + text;
				i = after;
			} else if (c === "#" && word === undefined) {
				i = indexOr(src, "\n", i);
			} else if (c === "\n") {
				endCommand();
				i++;
				for (const { end, tabs } of heredocs) i = afterHeredoc(src, i, end, tabs);
				heredocs = [];
			} else if (/\s/.test(c)) {
				endWord();
				i++;
			} else if (c === "<" || c === ">" || (c === "&" && src[i + 1] === ">")) {
				// A number right before it is the redirection's, not a word.
				if (word !== undefined && /^\d+$/.test(word)) word = undefined;
				endWord();
				if (src.startsWith("<<", i) && src[i + 2] !== "<") {
					const tabs = src[i + 2] === "-";
					heredoc = { tabs };
					i += tabs ? 3 : 2;
				} else {
					redirect = true;
					i += /^(?:<<<|&>>|&>|>>|>&|<&|<>|>\||<|>)/.exec(src.slice(i, i + 3))![0].length;
				}
			} else if (c === "(") {
				endCommand();
				i = src[i + 1] === "(" ? indexOr(src, "))", i) + 2 : this.read(src, inner(scope), i + 1, true);
			} else if (c === ")") {
				endCommand();
				i++;
				if (nested) return i;
			} else if (c === ";" || c === "&" || c === "|") {
				const twice = src[i + 1] === c;
				endCommand(c === "|" && !twice);
				i += twice ? 2 : 1;
			} else if (c === "~" && word === undefined && /^(?:[/\s;&|)]|$)/.test(src.slice(i + 1, i + 2))) {
				word = this.#home;
				i++;
			} else {
				word = (word ?? "") + c;
				i++;
			}
		}
		endCommand();
		return i;
	}

	/** The `$…` or backquoted expansion at `at`: its text, and where it ends. Commands inside it are read too. */
	#expand(src: string, at: number, scope: Scope): readonly [string, number] {
		if (src[at] === "`") {
			const end = indexOr(src, "`", at + 1);
			const body = src.slice(at + 1, end);
			this.read(body, inner(scope));
			return [printed(body, scope), end + 1];
		}
		if (src.startsWith("$((", at)) return [UNKNOWN, indexOr(src, "))", at) + 2];
		if (src[at + 1] === "(") {
			const after = this.read(src, inner(scope), at + 2, true);
			return [printed(src.slice(at + 2, after - 1), scope), after];
		}
		const name = /^\$(?:(\w+)|\{(\w+)\})/.exec(src.slice(at, at + 200));
		if (name !== null) return [this.#variable(name[1] ?? name[2]!, scope), at + name[0].length];
		if (src[at + 1] === "{") return [UNKNOWN, indexOr(src, "}", at) + 1];
		if (/[@*#?$!-]/.test(src[at + 1] ?? "")) return [UNKNOWN, at + 2];
		// `$'…'` and `$"…"` are quotes; a lone `$` is itself.
		return [/['"]/.test(src[at + 1] ?? "") ? "" : "$", at + 1];
	}

	#variable(name: string, scope: Scope): string {
		const set = scope.vars.get(name);
		if (set !== undefined) return set;
		if (name === "HOME") return this.#home;
		return name === "PWD" ? (scope.folder ?? UNKNOWN) : UNKNOWN;
	}

	/** One simple command: moves `scope` for a `cd`, notes the folder of a `git worktree add`. */
	#run(all: readonly string[], scope: Scope): void {
		let words = all;
		while (words.length > 0 && KEYWORDS.has(words[0]!)) words = words.slice(1);
		const command = words.findIndex((word) => !ASSIGNMENT.test(word));
		if (command === -1 || words[0] === "export") {
			for (const word of words) assign(word, scope);
			return;
		}
		words = unwrapped(words.slice(command));
		const [program = "", ...args] = words;
		const name = posix.basename(program);
		if (name === "for") scope.vars.set(args[0] ?? "", UNKNOWN);
		else if (name === "cd" || name === "pushd") {
			const to = args.find((arg) => !/^-./.test(arg));
			scope.folder = to === undefined ? this.#home : to === "-" ? undefined : moved(scope.folder, to);
		} else if (name === "popd") scope.folder = undefined;
		else if (name === "eval") this.read(args.join(" "), scope);
		else if (SHELLS.has(name)) {
			const flag = args.findIndex((arg) => /^-[a-z]*c$/.test(arg));
			if (flag !== -1) this.read(args[flag + 1] ?? "", inner(scope));
		} else if (name === "git") {
			const folder = addFolder(args, scope.folder);
			if (folder !== undefined) this.found.add(folder);
		}
	}
}

/** The folder a git call with `args` in `folder` adds a worktree from; `undefined` when it adds none or can't be known. */
function addFolder(args: readonly string[], folder: string | undefined): string | undefined {
	let at = folder;
	let i = 0;
	for (; args[i]?.startsWith("-"); i++) {
		const arg = args[i]!;
		if (arg === "-C") at = moved(at, args[++i] ?? "");
		else if (arg === "--git-dir") at = moved(at, repositoryOf(args[++i] ?? ""));
		else if (arg.startsWith("--git-dir=")) at = moved(at, repositoryOf(arg.slice("--git-dir=".length)));
		else if (GIT_VALUES.has(arg)) i++;
		else if (arg === "--help" || arg === "-h" || arg === "--version") return undefined;
	}
	if (args[i] !== "worktree" || args[i + 1] !== "add") return undefined;
	const rest = args.slice(i + 2);
	return rest.includes("--help") || rest.includes("-h") ? undefined : at;
}

/** The working folder of git folder `path`. */
function repositoryOf(path: string): string {
	return posix.basename(path) === ".git" ? posix.dirname(path) : path;
}

/** `words` without the programs that only run the command after them. */
function unwrapped(words: readonly string[]): readonly string[] {
	let rest = words;
	for (;;) {
		const name = posix.basename(rest[0] ?? "");
		const values = WRAPPERS.get(name);
		if (values === undefined) return rest;
		let i = 1;
		for (; i < rest.length && (rest[i]!.startsWith("-") || (name === "env" && ASSIGNMENT.test(rest[i]!))); i++) {
			// `command -v git` looks the program up, it doesn't run it.
			if (name === "command" && /^-[vV]$/.test(rest[i]!)) return [];
			if (values.includes(rest[i]!)) i++;
		}
		rest = rest.slice(name === "timeout" ? i + 1 : i);
	}
}

/** `folder` after a move to `path`; `undefined` when that can't be known. */
function moved(folder: string | undefined, path: string): string | undefined {
	if (path.includes(UNKNOWN)) return undefined;
	if (posix.isAbsolute(path)) return posix.resolve(path);
	return folder === undefined ? undefined : posix.resolve(folder, path);
}

function assign(word: string, scope: Scope): void {
	const match = ASSIGNMENT.exec(word);
	if (match !== null) scope.vars.set(match[1]!, match[2] === "" ? word.slice(match[0].length) : UNKNOWN);
}

/** What substitution `body` prints, where that is the folder it runs in. */
function printed(body: string, scope: Scope): string {
	return HERE.test(body) ? (scope.folder ?? UNKNOWN) : UNKNOWN;
}

/** A subshell's scope: what it changes stays inside. */
function inner({ folder, vars }: Scope): Scope {
	return { folder, vars: new Map(vars) };
}

function indexOr(src: string, text: string, from: number): number {
	const at = src.indexOf(text, from);
	return at === -1 ? src.length : at;
}

/** Where the heredoc body starting at `at` and ending with the line `end` is over. */
function afterHeredoc(src: string, at: number, end: string, tabs: boolean): number {
	let i = at;
	while (i < src.length) {
		const stop = indexOr(src, "\n", i);
		const line = src.slice(i, stop);
		i = stop + 1;
		if ((tabs ? line.replace(/^\t+/, "") : line) === end) break;
	}
	return i;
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
