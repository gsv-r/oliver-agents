import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { applyEdits, modify, parse, type ParseError } from "jsonc-parser/lib/esm/main.js";

export type Cli = "codex" | "opencode" | "claude";
export type Run = (command: string, args: string[]) => boolean;

export function read(file: string): string {
  return existsSync(file) ? readFileSync(file, "utf8").replace(/^\uFEFF/, "") : "";
}

export function backup(file: string) {
  const copy = file + ".oliver.bak";
  if (existsSync(file) && !existsSync(copy)) copyFileSync(file, copy);
}

export function write(file: string, content: string) {
  mkdirSync(dirname(file), { recursive: true });
  if (read(file) === content) return;
  backup(file);
  writeFileSync(file, content, { mode: 0o600 });
}

export function json(file: string) {
  const errors: ParseError[] = [];
  const value = parse(read(file) || "{}", errors, { allowTrailingComma: true });
  if (errors.length || !value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid configuration: " + file);
  }
  return value;
}

export function update(file: string, path: string[], value: unknown) {
  const current = path.reduce((obj, key) => obj?.[key], json(file));
  if (JSON.stringify(current) === JSON.stringify(value)) return;
  const source = read(file) || "{}\n";
  const edits = modify(source, path, value, {
    formattingOptions: { insertSpaces: true, tabSize: 2, eol: "\n" },
  });
  write(file, applyEdits(source, edits));
}

export function paths(cli: Cli, home: string) {
  const env = home === homedir() ? process.env : {};
  const root = cli === "opencode" ? join(env.XDG_CONFIG_HOME || join(home, ".config"), "opencode")
    : cli === "claude" ? env.CLAUDE_CONFIG_DIR || join(home, ".claude")
    : env.CODEX_HOME || join(home, ".codex");
  const runtime = join(home, ".oliver", cli, "oliver.mjs");
  const settings = join(root, "settings.json");
  const config = cli === "codex" ? join(root, "config.toml")
    : cli === "claude" ? join(env.CLAUDE_CONFIG_DIR || home, ".claude.json")
    : join(root, existsSync(join(root, "opencode.jsonc")) ? "opencode.jsonc" : "opencode.json");
  const override = join(root, "AGENTS.override.md");
  return {
    root, config, runtime, settings,
    instructions: read(override).trim() ? override : join(root, "AGENTS.md"),
    hook: cli === "claude" ? settings : join(root, "hooks.json"),
    plugin: join(root, "plugins", "oliver.js"),
  };
}
