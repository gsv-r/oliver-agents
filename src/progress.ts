import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify, type TomlTable } from "smol-toml";
import { roles } from "./agents";
import type { Cli } from "./files";
import { claudeAllows } from "./inventory";
import { route, type Model } from "./routing";

type Recovery = {
  action: "none" | "review" | "pause" | "resume" | "reassign";
  model?: string;
  excluded: string[];
};

type Assignment = { home?: string; agent?: string; pins?: ReadonlyMap<string, string> };

const maxBytes = 64 * 1024;

export function checkpoint(root: string) {
  const dir = join(root, ".oliver");
  const file = join(dir, "progress.md");
  const folder = lstatSync(dir, { throwIfNoEntry: false });
  if (!folder) return;
  if (!folder.isDirectory()) throw new Error("Invalid checkpoint directory");
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isFile() || info.size > maxBytes) throw new Error("Invalid checkpoint file");
  const text = readFileSync(file, "utf8");
  const header = /^(\uFEFF?\+\+\+(\r?\n))([\s\S]*?)(\r?\n\+\+\+(?:\r?\n|$))/.exec(text);
  if (!header) throw new Error("Invalid checkpoint header");
  let state: TomlTable;
  try {
    state = parse(header[3]);
  } catch {
    throw new Error("Invalid checkpoint header");
  }
  return { file, text, state, prefix: header[1], eol: header[2],
    suffix: header[4] + text.slice(header[0].length) };
}

export function decide(state: TomlTable, cli: Cli, models: Model[], excluded: string[], { agent, pins, home }: Assignment): Recovery {
  const none = { action: "none", excluded } as const;
  const review = { action: "review", excluded } as const;
  const { status, tier, model, exhausted = [] } = state;
  if (state.cli !== "codex" && state.cli !== "claude" && state.cli !== "opencode") return review;
  if (state.cli !== cli || status === "completed") return none;
  if (agent && state.agent !== agent) return review;
  if (state.agent === "oliver-planner" && tier !== "strong") return review;
  const fixed = typeof state.agent === "string" && state.agent.startsWith("oliver-")
    ? pins?.get(state.agent.slice("oliver-".length)) : undefined;
  if (fixed && fixed !== model) return review;
  if (status !== "active" && status !== "quota" && status !== "paused") return review;
  if (tier !== "strong" && tier !== "medium" && tier !== "light") return review;
  if (typeof model !== "string" || !model.trim() || !Array.isArray(exhausted)
    || !exhausted.every(id => typeof id === "string" && id.trim())) return review;

  const unavailable = new Set([...excluded, ...exhausted as string[]]);
  if (status === "quota") unavailable.add(model);
  const blocked = [...unavailable];
  const replace = unavailable.has(model);
  if (status === "paused" || (fixed && replace)) return { action: "pause", excluded: blocked };
  const eligible = models.filter(candidate => (replace || candidate.id === model)
    && (cli !== "claude" || !state.agent || claudeAllows(candidate.id, !!fixed, home)));
  const pick = route(eligible, tier, blocked);
  return pick ? { action: replace ? "reassign" : "resume", model: pick.id, excluded: blocked }
    : { action: "pause", excluded: blocked };
}

export function recovery(root: string, cli: Cli, models: Model[], excluded: string[] = [], assignment: Assignment = {}): Recovery {
  try {
    const saved = checkpoint(root);
    return saved ? decide(saved.state, cli, models, excluded, assignment) : { action: "none", excluded };
  } catch {
    return { action: "review", excluded };
  }
}

type QuotaChange = Assignment & { agent: string; current: string; confirmed?: string };

// Only Oliver reports exhaustion or confirms a replacement after checking the host.
export function updateQuota(root: string, cli: Cli, models: Model[], excluded: string[], change: QuotaChange) {
  const saved = checkpoint(root);
  const { agent, current, confirmed } = change;
  const role = agent.slice("oliver-".length);
  if (!saved || !agent.startsWith("oliver-") || role === "oliver" || !Object.hasOwn(roles, role)
    || saved.state.model !== current || (saved.state.status !== "active" && saved.state.status !== "quota")) {
    throw new Error("Expected the current specialist and model on an active or quota checkpoint.");
  }
  const prior = decide(saved.state, cli, models, excluded, change);
  if (prior.action === "none" || prior.action === "review") throw new Error("Review the checkpoint before updating quota.");
  const exhausted = new Set((saved.state.exhausted ?? []) as string[]);
  exhausted.add(current);
  if (confirmed !== undefined) {
    if (saved.state.status !== "quota" && !prior.excluded.includes(current)) throw new Error("No quota interruption.");
    exhausted.delete(confirmed);
  }
  const next = { ...saved.state, status: confirmed === undefined ? "quota" : "active",
    model: confirmed ?? current, exhausted: [...exhausted] };
  if (confirmed !== undefined && decide(next, cli, models, excluded, change).action !== "resume") {
    throw new Error("Cannot resume with this model. Check availability, quota, tier and fixed bindings.");
  }
  const text = saved.prefix + stringify(next).trimEnd().replace(/\r?\n/g, saved.eol) + saved.suffix;
  if (Buffer.byteLength(text) > maxBytes) throw new Error("Checkpoint exceeds 64 KiB.");
  if (text === saved.text) return;
  const temporary = saved.file + "." + randomUUID() + ".tmp";
  writeFileSync(temporary, text, { flag: "wx", mode: 0o600 });
  try {
    if (checkpoint(root)?.text !== saved.text) throw new Error("Checkpoint changed. Reread it before retrying.");
    renameSync(temporary, saved.file);
  } catch (error) {
    unlinkSync(temporary);
    throw error;
  }
}
