#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { doctor, install } from "./setup";
import { createInterface } from "node:readline/promises";
import { wizard, yes } from "./wizard";
import { preferences, configFile } from "./preferences";
import { catalog, providers } from "./catalog";
import { requestApproval } from "./approval";
import { graphifyCommand, playwrightCommand, loginContext7, context7Status } from "./requirements";
import { paths, type Cli, type Run } from "./files";
import { bindings, inventory } from "./inventory";
import { recovery, updateQuota } from "./progress";
import { checkDelegation, codexStartContext, exhaustedModels } from "./delegation";
import { route, classify, needsApproval, type Model } from "./routing";

const home = homedir();
const targets: Cli[] = ["codex", "opencode", "claude"];
const [action = "install", target, mode, ...extra] = process.argv.slice(2);
const hook = mode === "--hook";
const gate = hook || mode === "--gate";
const usage = "Oliver | install [cli] | doctor [cli] | models <cli> [--provider] | approve <cli> | tokens <entrada> <saída> [referência]\nCLI: codex, opencode, claude";

const run: Run = (command, args) => {
  const probe = args.includes("--version") || (command === "node" && args[0] === "-e");
  // Keep home paths out of cmd.exe. npm runs from home and receives a fixed relative prefix.
  const shim = process.platform === "win32" && ["npx", "npm", "codex", "opencode"].includes(command);
  // Outer npx --package paths are relative to the caller, not the user's home.
  const env = command === "npx" || command === "npm" ? Object.fromEntries(
    Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "npm_config_package")
  ) : undefined;
  const result = spawnSync(shim ? "cmd.exe" : command,
    shim ? ["/d", "/s", "/c", command === "npx" ? "npx.cmd" : command, ...args] : args, {
      cwd: home, env, stdio: probe ? "ignore" : "inherit", windowsHide: true,
      timeout: probe ? 10_000 : undefined,
    });
  if (!probe && result.status !== 0) console.error("Failed to execute " + command + " " + args.join(" "));
  return result.status === 0;
};

async function interactive<T>(callback: (ask: (prompt: string) => Promise<string>) => Promise<T>) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Abra um terminal interativo. " + usage);
  const io = createInterface({input:process.stdin, output:process.stdout});
  try {
    return await callback(prompt => io.question(prompt));
  } finally {
    io.close();
  }
}

const warning = "Um modelo light pode errar mais em tarefas pesadas. Só prosseguirei com sua autorização.";
function printModels(cli: Cli, models: Model[]) {
  console.log(cli + " | IDs detectados ou configurados. Confirme o acesso na CLI.");
  if (!models.length) console.log("Nenhum ID encontrado. Confira sua conta ou ~/.oliver/models.json.");
  for (const model of models) {
    console.log([model.id, classify(model) ?? "defina o tier", needsApproval(model, "strong") ? "requer autorização para tarefa pesada" : ""].join("\t").trim());
  }
  if (models.some(m => needsApproval(m, "strong"))) console.log(warning);
}

function tokens(args: string[]) {
  const [input, output, prior] = args.map(Number);
  if (args.length < 2 || args.length > 3 || args.some(n => !/^\d+$/.test(n) || !Number.isSafeInteger(+n))
    || !Number.isSafeInteger(input + output) || prior === 0) throw new Error(usage);
  const total = input + output;
  const change = prior ? " | variação: " + Math.round((total / prior - 1) * 1000) / 10 + "%" : "";
  console.log(total + " tokens (" + input + " entrada, " + output + " saída)" + change);
}

async function main() {
  if (action === "--help" || action === "-h") return console.log(usage);
  if (action === "tokens") return tokens(process.argv.slice(3));
  const guided = action === "install" && target === undefined;
  const choice = guided ? await interactive(ask => wizard(home, ask)) : undefined;
  if (guided && !choice) return console.log("Instalação cancelada.");
  const selected = choice ? [choice.cli] : target ? targets.filter(cli => cli === target)
    : targets.filter(cli => existsSync(dirname(paths(cli, home).runtime)));
  if (action === "models" && (target === "claude" || target === "codex") && mode === "--provider" && !extra.length) {
    const provider = providers[target];
    const key = process.env[provider.key];
    if (!key) throw new Error("Variável ausente: " + provider.key);
    if (!await interactive(ask => yes(ask, "Enviar " + provider.key + " a " + provider.domain + " para listar os modelos da conta?"))) return;
    const local = new Map(inventory(target, home).map(m => [m.id, m]));
    const models = await catalog(target, key);
    return printModels(target, models.map(m => local.get(m.id) ?? m));
  }
  if (target && selected.length === 1 && !mode && (action === "models" || action === "approve")) {
    const cli = selected[0];
    const models = inventory(cli, home);
    if (action === "models") return printModels(cli, models);
    const approval = requestApproval(process.cwd(), cli, home, models, exhaustedModels());
    console.log(approval.warning + " Só prosseguirei com sua autorização.");
    if (!await interactive(ask => yes(ask, "Autoriza esta tarefa com esse modelo?"))) {
      process.exitCode = 1;
      return console.log("Tarefa não autorizada.");
    }
    approval.confirm();
    return console.log("Autorização registrada para esta etapa.");
  }
  if (action === "doctor" && target === "codex" && mode === "--start" && !extra.length) {
    const additionalContext = codexStartContext(home, readFileSync(0, "utf8"));
    if (additionalContext) console.log(JSON.stringify({ hookSpecificOutput: {
      hookEventName: "SubagentStart", additionalContext,
    } }));
    return;
  }
  if (action === "doctor" && mode === "--delegate" && selected.length === 1 && !extra.length) {
    const cli = selected[0];
    let reason;
    try {
      reason = checkDelegation(cli, home, JSON.parse(readFileSync(0, "utf8")));
    } catch {
      reason = "Cannot verify the Oliver delegation input or configuration.";
    }
    if (!reason) return;
    if (cli === "opencode") {
      process.exitCode = reason.includes("oliver approve") ? 3 : 1;
      console.error(reason);
      return;
    }
    return console.log(JSON.stringify({ hookSpecificOutput: {
      hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason,
    } }));
  }
  const transition = action === "doctor" && target && selected.length === 1 &&
    ((mode === "--quota" && extra.length === 2) || (mode === "--resume" && extra.length === 3));
  if (!selected.length || (!transition && (extra.length || (mode && !gate))) ||
      !(action === "doctor" || (action === "install" && !mode))) throw new Error(usage);
  const failures: string[] = [];
  const bundle = fileURLToPath(import.meta.url);
  for (const cli of selected) {
    if (action === "install") {
      if (!bundle.endsWith(".mjs")) throw new Error("Run bun run build and use dist/oliver.mjs");
      const missing = install(cli, home, bundle, run, choice?.prefs);
      if (missing.length) throw new Error("Requisitos pendentes: " + missing.join(", ") + ". Corrija e repita a instalação.");
    }
    const problems = doctor(cli, home, run, bundle.endsWith(".mjs") ? bundle : undefined);
    if (problems.length) {
      failures.push(cli + ": " + problems.join(", ") + ". Repair with oliver install " + cli);
      continue;
    }
    if (gate) continue;
    const prefs = preferences(cli, home);
    if (choice) {
      console.log("Oliver instalado em " + cli + ". Abra uma nova sessão na CLI.");
      if (cli === "codex") console.log("Em /hooks, revise e autorize as três verificações do Oliver.");
      if (choice.login || (prefs.context7 && cli === "claude")) console.log(loginContext7(cli, home, run));
      else if (prefs.context7) console.log("Confira a conexão do Context7 na CLI antes de consultar documentação.");
    } else if (!transition) {
      console.log(cli + ": Oliver configuration verified. " + (prefs.context7 ? context7Status(cli, home) : "Context7 desativado."));
      console.log("Config: " + configFile(cli, home));
      console.log("Permissions=" + prefs.permissions + " Git=" + prefs.git + " Remote=" + prefs.remote);
      const graph = graphifyCommand(home, run);
      if (graph !== "graphify") console.log("Graphify: " + graph);
      if (prefs.playwright) console.log("Playwright: " + playwrightCommand(home));
      if (prefs.frontendSkill) console.log("UI skill: " + prefs.frontendSkill);
      if (prefs.ponytail) console.log("Coding skill: ponytail");
      if (cli === "codex") console.log("Review and approve Oliver's UserPromptSubmit, PreToolUse and SubagentStart commands in /hooks.");
    }
    const models = inventory(cli, home);
    const exhausted = exhaustedModels();
    const pins = bindings(cli, home);
    if (transition) {
      const [agent, current, confirmed] = extra;
      updateQuota(process.cwd(), cli, models, exhausted, { agent, current, confirmed, pins, home });
    }
    const saved = action === "doctor" ? recovery(process.cwd(), cli, models, exhausted, { pins, home }) : undefined;
    if (saved && saved.action !== "none") {
      const hint = saved.model ? " " + saved.model : " (check .oliver/progress.md before resuming)";
      console.log("Checkpoint: " + saved.action + hint);
    }
    if (transition) continue;
    if (choice) console.log(models.length + " modelos. Para listar: node \"" + paths(cli, home).runtime + "\" models " + cli);
    const heavy = route(models, "strong", saved?.excluded ?? exhausted);
    const needsConsent = models.filter(m => needsApproval(m, "strong")
      && (m === heavy || m.tier === "strong" || [...pins.values()].includes(m.id) || saved?.model === m.id));
    if (needsConsent.length) console.log(needsConsent.map(m => m.id).join(", ") + " — " + warning);
    if (choice) continue;
    for (const tier of ["strong", "medium", "light"] as const) {
      const pick = route(models, tier, saved?.excluded ?? exhausted);
      console.log(tier + ": " + (pick ? pick.id + " (" + classify(pick) + ")" : "verify availability in host"));
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));
}

try {
  await main();
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  if (hook) console.log(JSON.stringify({ decision: "block", reason }));
  else {
    console.error(reason);
    process.exitCode = 1;
  }
}
