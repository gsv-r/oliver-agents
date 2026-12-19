import { createHash } from "node:crypto";
import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "smol-toml";
import { instructions, readOnlyRoles, roles } from "./agents";
import { json, paths, read, update, write, type Cli, type Run } from "./files";
import { provision, requirements } from "./requirements";
import { configFile, preferences } from "./preferences";
import { bindings } from "./inventory";

const start = "<!-- oliver-agents -->";
const end = "<!-- /oliver-agents -->";

function command(runtime: string, cli: Cli) {
  if (/["$\x60%\r\n]/.test(runtime)) throw new Error("Unsupported shell characters in home path");
  return 'node "' + runtime.replaceAll("\\", "/") + '" doctor ' + cli;
}

export function agents(cli: Cli, home: string, pins = bindings(cli, home), prefs = preferences(cli, home)) {
  const { root, runtime } = paths(cli, home);
  const files = new Map<string, string>();
  for (const [role, description] of Object.entries(roles)) {
    const main = role === "oliver";
    if (!main && !prefs.agents.includes(role)) continue;
    const name = main ? role : "oliver-" + role;
    const model = pins.get(role);
    const body = instructions(role, cli, command(runtime, cli), pins, prefs.agents);
    const base = join(root, "agents", name);
    if (cli === "codex") {
      files.set(base + ".toml", stringify({ name, description, ...(model && { model }), developer_instructions: body }));
    } else {
      let mode = cli === "opencode" ? "mode: " + (main ? "primary" : "subagent") + "\n" : "";
      if (model) mode += "model: " + JSON.stringify(model) + "\n";
      if (readOnlyRoles.has(role)) mode += cli === "claude" ? "disallowedTools: Edit, Write, NotebookEdit\n"
        : 'permissions:\n  - { action: edit, resource: "*", effect: deny }\n';
      files.set(base + ".md", "---\nname: " + name + "\ndescription: " + JSON.stringify(description)
        + "\n" + mode + "---\n\n" + body + "\n");
    }
  }
  return files;
}

function globalInstructions(runtime: string, home: string) {
  return [start, "For the primary session only. Specialist sessions follow their assigned role.",
    instructions("oliver", "codex", command(runtime, "codex"), bindings("codex", home), preferences("codex", home).agents), end].join("\n");
}

function plugin(runtime: string) {
  return `import { execFileSync } from "node:child_process";
import { Plugin } from "@opencode/plugin";
export default Plugin.define({
  id: "oliver.gate",
  async setup(ctx) {
    await ctx.session.hook("prompt", () => {
      execFileSync("node", [${JSON.stringify(runtime)}, "doctor", "opencode", "--gate"], { windowsHide: true });
    });
    async function selectedModel(agentID, sessionID) {
      const agent = await ctx.agent.get({ agentID });
      if (!agent) throw new Error("Missing agent");
      const model = agent.model ?? (await ctx.session.get({ sessionID }))?.model;
      if (!model?.providerID || !model?.id) throw new Error("Missing model");
      return model.providerID + "/" + model.id;
    }
    // The permission event lists agent names but omits the tool's model override.
    await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "subagent") return;
      const { agent, model } = event.input ?? {};
      if (typeof agent !== "string" || !agent.startsWith("oliver-") || model === undefined) return;
      if (model !== await selectedModel(agent, event.sessionID)) {
        throw new Error("Model override conflicts with the Oliver specialist profile or inherited model.");
      }
    });
    await ctx.permission.hook("evaluate", async (event) => {
      if (event.action !== "subagent") return;
      for (const name of event.resources) {
        if (!name.startsWith("oliver-")) continue;
        try {
          const tool_input = { subagent_type: name, model: await selectedModel(name, event.sessionID) };
          execFileSync("node", [${JSON.stringify(runtime)}, "doctor", "opencode", "--delegate"], {
            input: JSON.stringify({ cwd: ctx.location.directory, tool_input }), windowsHide: true
          });
        } catch (error) {
          event.effect = "deny";
          event.message = error?.status === 3
            ? ${JSON.stringify("Modelo light pode errar mais nesta tarefa pesada. Só prosseguirei com sua autorização. Confirme com " + command(runtime, "opencode").replace(/ doctor opencode$/, " approve opencode"))}
            : "Verify the Oliver specialist model and active assignment in .oliver/progress.md.";
          return;
        }
      }
    });
  }
});
`;
}

type Hook = { type: string; command?: string; async?: boolean };
type Group = { hooks: Hook[]; matcher?: string };
function hooks(file: string, event = "UserPromptSubmit"): Group[] {
  const groups = json(file).hooks?.[event] ?? [];
  if (!Array.isArray(groups) || groups.some(g => !Array.isArray(g?.hooks) || g.hooks.some((h: Hook) => !h?.type))) {
    throw new Error("Invalid " + event + " in " + file);
  }
  return groups;
}

function validateTarget(cli: Cli, home: string) {
  const p = paths(cli, home);
  command(p.runtime, cli);
  if (cli === "opencode") {
    json(p.config);
    return;
  }
  for (const { event } of hookRules(p.runtime, cli)) hooks(p.hook, event);
  if (cli === "claude") {
    if (json(p.settings).disableAllHooks === true) throw new Error("Claude hooks disabled");
    return;
  }
  const current = read(p.instructions);
  const from = current.indexOf(start);
  const to = current.indexOf(end);
  if ((from < 0) !== (to < 0) || to < from || from !== current.lastIndexOf(start) || to !== current.lastIndexOf(end)) {
    throw new Error("Broken Oliver markers in " + p.instructions);
  }
}

function configure(cli: Cli, home: string) {
  const p = paths(cli, home);
  if (cli === "opencode") {
    write(p.plugin, plugin(p.runtime));
    update(p.config, ["default_agent"], "oliver");
    return;
  }
  if (cli === "claude") update(p.settings, ["agent"], "oliver");
  else {
    const current = read(p.instructions);
    const block = globalInstructions(p.runtime, home);
    const from = current.indexOf(start);
    const to = current.indexOf(end);
    if (from < 0 && to < 0) write(p.instructions, block + "\n\n" + current);
    else write(p.instructions, current.slice(0, from) + block + current.slice(to + end.length));
  }
  for (const rule of hookRules(p.runtime, cli)) {
    const { event, cmd, matcher } = rule;
    const groups = hooks(p.hook, event);
    const clean = groups.map(g => ({
      ...g, hooks: g.hooks.filter(h => h.type !== "command" || h.command !== cmd)
    })).filter(g => g.hooks.length);
    update(p.hook, ["hooks", event], [...clean, { matcher, hooks: [{ type: "command", command: cmd }] }]);
  }
}

function hookRules(runtime: string, cli: Cli) {
  const base = command(runtime, cli);
  return [
    { event: "UserPromptSubmit", cmd: base + " --hook" },
    { event: "PreToolUse", cmd: base + " --delegate", matcher: cli === "codex" ? "^(collaborationspawn_agent|spawn_agent|Agent)$" : "^(Agent|Task)$" },
    ...(cli === "codex" ? [{ event: "SubagentStart", cmd: base + " --start", matcher: "^oliver-" }] : []),
  ];
}

function checksum(code: string) {
  return createHash("sha256").update(code).digest("hex") + "\n";
}

export function install(cli: Cli, home: string, bundle: string, run: Run, prefs = preferences(cli, home)) {
  const runtime = paths(cli, home).runtime;
  const code = read(bundle);
  if (!code.trim()) throw new Error("Missing Oliver bundle");
  const pins = bindings(cli, home);
  const profiles = agents(cli, home, pins, prefs);
  const all = agents(cli, home, pins, { ...prefs, agents: Object.keys(roles) });
  validateTarget(cli, home);
  provision(cli, home, run, prefs);
  // Do not replace the user's default agent with a broken installation.
  const missing = requirements(cli, home, run, prefs);
  if (missing.length) return missing;
  validateTarget(cli, home);
  // Only retire unchanged Oliver profiles. Leave edited and third-party files alone.
  for (const [file, content] of all) {
    if (profiles.has(file) || read(file) !== content) continue;
    let archive = file + ".disabled";
    for (let i = 1; existsSync(archive); i++) archive = file + ".disabled." + i;
    renameSync(file, archive);
  }
  write(configFile(cli, home), JSON.stringify(prefs, null, 2) + "\n");
  write(runtime, code);
  write(runtime + ".sha256", checksum(code));
  for (const [file, content] of profiles) write(file, content);
  configure(cli, home);
  return [];
}

export function doctor(cli: Cli, home: string, run: Run, bundle?: string): string[] {
  const problems = requirements(cli, home, run);
  const p = paths(cli, home);
  const code = read(p.runtime);
  if (!code.trim() || read(p.runtime + ".sha256") !== checksum(code)
    || (bundle && bundle !== p.runtime && read(bundle) !== code)) problems.push("Oliver runtime");
  for (const [file, content] of agents(cli, home)) {
    if (read(file) !== content) problems.push("Missing or modified agent " + file);
  }
  if (cli === "opencode") {
    if (json(p.config).default_agent !== "oliver") problems.push("OpenCode default_agent");
    if (read(p.plugin) !== plugin(p.runtime)) problems.push("OpenCode gate");
  } else {
    for (const { event, cmd, matcher } of hookRules(p.runtime, cli)) {
      const active = hooks(p.hook, event).some(g => g.matcher === matcher
        && g.hooks.some(h => h.type === "command" && h.command === cmd && !h.async));
      if (!active) problems.push(event + " gate");
    }
    if (cli === "claude") {
      const settings = json(p.settings);
      if (settings.agent !== "oliver") problems.push("Claude default agent");
      if (settings.disableAllHooks === true) problems.push("Claude hooks disabled");
    } else if (!read(p.instructions).includes(globalInstructions(p.runtime, home))) problems.push("Codex AGENTS.md");
  }
  return problems;
}
