import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { classify, type Model } from "./routing";
import { json, paths, type Cli } from "./files";
import { roles } from "./agents";

const aliases = ["opus", "sonnet", "haiku", "fable"];

function claudeEnv(home?: string) {
  const settings = home && read(paths("claude", home).settings);
  return { ...settings?.env, ...process.env };
}

export function claudeAlias(name: string, home?: string): string | undefined {
  if (!aliases.includes(name)) return;
  const id = claudeEnv(home)[`ANTHROPIC_DEFAULT_${name.toUpperCase()}_MODEL`];
  if (typeof id === "string" && !aliases.includes(id)) return id;
}

export function claudeAllows(id: string, fixed: boolean, home?: string) {
  const env = claudeEnv(home);
  const forced = env.CLAUDE_CODE_SUBAGENT_MODEL;
  if (forced && /^(1|true|yes|on)$/i.test(env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE ?? "")
    && forced !== id && claudeAlias(forced, home) !== id) return false;
  return fixed || aliases.some(alias => claudeAlias(alias, home) === id);
}

function read(path: string) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

export function configured(cli: Cli, home: string): (Model & { roles?: string[] })[] {
  const entries = json(join(home, ".oliver", "models.json"))[cli] ?? [];
  if (!Array.isArray(entries)) throw new Error("Expected a model list for " + cli);
  const seen = new Set<string>();
  for (const model of entries) {
    if (typeof model?.id !== "string" || !/^[\w][\w./:@+-]*(?:\[(?:1m|200k)\])?$/i.test(model.id)
      || seen.has(model.id)
      || (model.tier !== undefined && !["strong", "medium", "light"].includes(model.tier))
      || (model.free !== undefined && typeof model.free !== "boolean")) {
      throw new Error("Invalid or duplicate model in ~/.oliver/models.json for " + cli);
    }
    seen.add(model.id);
  }
  return entries;
}

export function bindings(cli: Cli, home: string) {
  const pins = new Map<string, string>();
  const entries = configured(cli, home);
  for (const model of entries) {
    if (model?.roles === undefined) continue;
    const { id } = model;
    if (!Array.isArray(model.roles)
      || /^(inherit|default|sonnet|opus|haiku|fable)$/i.test(id)
      || (cli === "opencode" && !/^[\w.-]+\/[\w].*/.test(id))
      || !classify(model)) {
      throw new Error("Invalid or duplicate model binding in ~/.oliver/models.json for " + cli);
    }
    for (const role of model.roles) {
      if (typeof role !== "string" || !Object.hasOwn(roles, role) || role === "oliver" || pins.has(role)) {
        throw new Error("Unknown or duplicate specialist binding for " + cli);
      }
      pins.set(role, id);
    }
  }
  return pins;
}

export function inventory(cli: Cli, home: string): Model[] {
  const models = new Map<string, Model>();
  function add(id: unknown, tier?: Model["tier"], free?: boolean) {
    if (typeof id !== "string" || !/^[^\s\x00-\x1f]+$/.test(id)) return;
    const model: Model = { id };
    if (tier === "strong" || tier === "medium" || tier === "light") model.tier = tier;
    if (typeof free === "boolean") model.free = free;
    models.set(id, model);
  }

  if (cli === "codex") {
    const cached = read(join(paths(cli, home).root, "models_cache.json"))?.models;
    if (Array.isArray(cached)) {
      for (const model of cached) {
        if (model?.visibility === undefined || model.visibility === "list") add(model?.slug);
      }
    }
  } else if (cli === "claude") {
    const settings = read(paths(cli, home).settings);
    add(settings?.model);
    if (Array.isArray(settings?.availableModels)) {
      for (const id of settings.availableModels) add(id);
    }
    for (const [key, id] of Object.entries(claudeEnv(home))) {
      if (/^(ANTHROPIC_(DEFAULT_\w+_|SMALL_FAST_)?MODEL|CLAUDE_CODE_SUBAGENT_MODEL)$/.test(key)) add(id);
    }
  } else {
    try {
      // Node cannot launch npm's Windows .cmd shim directly. Only pass literal arguments.
      const windows = process.platform === "win32";
      const output = execFileSync(windows ? join(process.env.SystemRoot!, "System32", "cmd.exe") : "opencode",
        windows ? ["/d", "/c", "opencode models --standalone"] : ["models", "--standalone"], {
        cwd: home,
        encoding: "utf8", shell: false, timeout: 10_000, windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      });
      for (const id of output.split(/\r?\n/)) {
        if (/^[\w.-]+\/\S+$/.test(id)) add(id);
      }
    } catch {
      // Only explicitly verified models remain available if discovery fails.
    }
  }

  for (const model of configured(cli, home)) add(model?.id, model?.tier, model?.free);
  return [...models.values()];
}
