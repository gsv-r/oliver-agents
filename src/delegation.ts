import { isAbsolute, join } from "node:path";
import { roles } from "./agents";
import { paths, read, type Cli } from "./files";
import { agents } from "./setup";
import { bindings, claudeAlias, claudeAllows, configured, inventory } from "./inventory";
import { checkpoint, decide } from "./progress";
import { approved } from "./approval";
import { needsApproval } from "./routing";

export function exhaustedModels() {
  return process.env.OLIVER_EXHAUSTED?.split(",").map(id => id.trim()).filter(Boolean) ?? [];
}

// SubagentStart reports the active model. A profile pin alone is not evidence of it.
export function codexStartContext(home: string, input: string): string | undefined {
  const stop = "Stop before acting. Oliver could not verify the active Codex model. Report blocked to Oliver.";
  try {
    const { agent_type, model, cwd, hook_event_name } = JSON.parse(input);
    if (typeof agent_type !== "string" || !agent_type.startsWith("oliver-")) return;
    if (hook_event_name !== "SubagentStart" || typeof model !== "string" || !/^[\w][\w.:/@+-]*(?:\[(?:1m|200k)\])?$/i.test(model)) return stop;
    const reason = checkDelegation("codex", home, { cwd, tool_input: { agent_type, model } });
    if (reason) return stop;
    return `Codex SubagentStart verified the active model for ${agent_type}: ${model}. It matches Oliver's active assignment.`;
  } catch {
    return stop;
  }
}

export function checkDelegation(cli: Cli, home: string, event: unknown): string | undefined {
  const { cwd, tool_input: input } = event as { cwd?: string; tool_input?: Record<string, unknown> };
  if (!input || typeof input !== "object") return "Missing delegation input.";
  const name = cli === "codex" ? input.agent_type ?? input.subagent_type : input.subagent_type;
  if (typeof name !== "string" || !name.startsWith("oliver-")) return;
  const role = name.slice("oliver-".length);
  if (!Object.hasOwn(roles, role) || role === "oliver") return "Unknown Oliver specialist.";
  if (typeof cwd !== "string" || !isAbsolute(cwd)) return "Missing project directory.";

  const pins = bindings(cli, home);
  const file = join(paths(cli, home).root, "agents", name + (cli === "codex" ? ".toml" : ".md"));
  if (read(file) !== agents(cli, home, pins).get(file)) {
    return "Specialist profile changed. Run oliver doctor and repair the installation before delegating.";
  }
  const fixed = pins.get(role);
  const requested = input.model;
  if (fixed && requested !== undefined && (cli === "claude" || requested !== fixed)) {
    return "Remove the model override for this fixed specialist.";
  }
  let model = requested;
  if (cli === "claude" && typeof requested === "string") model = claudeAlias(requested, home);
  if (cli !== "opencode" && requested === undefined) model = fixed;
  if (typeof model !== "string" || !model) return "An exact model ID is required before delegation.";
  if (cli === "claude" && !claudeAllows(model, !!fixed, home)) {
    return "CLAUDE_CODE_SUBAGENT_MODEL forces a different or unverified model for this specialist.";
  }

  // The OpenCode plugin already supplies the resolved ID. Avoid starting another server from its hook.
  const models = cli === "opencode"
    ? [configured(cli, home).find(item => item?.id === model) ?? { id: model }]
    : inventory(cli, home);
  const current = checkpoint(cwd);
  const saved = current && decide(current.state, cli, models, exhaustedModels(), { agent: name, pins, home });
  if (!current || !saved || saved.action !== "resume" || saved.model !== model) {
    return "Check the active specialist, model, capability and quota in .oliver/progress.md before delegating.";
  }
  if (current.state.tier === "strong" && needsApproval(models.find(item => item.id === model)!, "strong")
    && !approved(home, cwd, current)) {
    return `Modelo leve em tarefa complexa pode cometer mais erros. Defina task_id e peça ao usuário para executar oliver approve ${cli}.`;
  }
}
