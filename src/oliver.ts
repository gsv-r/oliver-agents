#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { doctor, install } from "./setup";
import { context7Status } from "./requirements";
import { paths, type Cli, type Run } from "./files";
import { bindings, inventory } from "./inventory";
import { recovery, updateQuota } from "./progress";
import { checkDelegation, codexStartContext, exhaustedModels } from "./delegation";
import { route, classify } from "./routing";

const home = homedir();
const targets: Cli[] = ["codex", "opencode", "claude"];
const [action, target, mode, ...extra] = process.argv.slice(2);
const hook = mode === "--hook";
const gate = hook || mode === "--gate";
const usage = "Usage: oliver install <codex|opencode|claude> or oliver doctor [cli]";

const run: Run = (command, args) => {
  const probe = args[0] === "--version";
  // Only constant installer arguments are passed to the Windows npx shim.
  const shim = process.platform === "win32" && command === "npx";
  // Outer npx --package paths are relative to the caller, not the user's home.
  const env = command === "npx" ? Object.fromEntries(
    Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "npm_config_package")
  ) : undefined;
  const result = spawnSync(shim ? "cmd.exe" : command,
    shim ? ["/d", "/s", "/c", "npx.cmd", ...args] : args, {
      cwd: home, env, stdio: probe ? "ignore" : "inherit", windowsHide: true,
      timeout: probe ? 10_000 : undefined,
    });
  if (!probe && result.status !== 0) console.error("Failed to execute " + command + " " + args.join(" "));
  return result.status === 0;
};

function main() {
  if (action === "--help" || action === "-h") return console.log(usage);
  const selected = target ? targets.filter(cli => cli === target)
    : targets.filter(cli => existsSync(dirname(paths(cli, home).runtime)));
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
    if (cli === "opencode") throw new Error(reason);
    return console.log(JSON.stringify({ hookSpecificOutput: {
      hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason,
    } }));
  }
  const transition = action === "doctor" && target && selected.length === 1 &&
    ((mode === "--quota" && extra.length === 2) || (mode === "--resume" && extra.length === 3));
  if (!selected.length || (!transition && (extra.length || (mode && !gate))) ||
      !(action === "doctor" || (action === "install" && target && !mode))) throw new Error(usage);
  const failures: string[] = [];
  const bundle = fileURLToPath(import.meta.url);
  for (const cli of selected) {
    if (action === "install") {
      if (!bundle.endsWith(".mjs")) throw new Error("Run bun run build and use dist/oliver.mjs");
      install(cli, home, bundle, run);
    }
    const problems = doctor(cli, home, run, bundle.endsWith(".mjs") ? bundle : undefined);
    if (problems.length) {
      failures.push(cli + ": " + problems.join(", ") + ". Repair with oliver install " + cli);
      continue;
    }
    if (gate) continue;
    if (!transition) {
      console.log(cli + ": Oliver configuration verified. " + context7Status(cli, home));
      if (cli === "codex") console.log("Review and approve Oliver's UserPromptSubmit, PreToolUse and SubagentStart commands in /hooks.");
    }
    const models = inventory(cli, home);
    const exhausted = exhaustedModels();
    const pins = bindings(cli, home);
    if (transition) {
      const [agent, current, confirmed] = extra;
      updateQuota(process.cwd(), cli, models, exhausted, { agent, current, confirmed, pins });
    }
    const saved = action === "doctor" ? recovery(process.cwd(), cli, models, exhausted, { pins }) : undefined;
    if (saved && saved.action !== "none") {
      const hint = saved.model ? " " + saved.model : " (check .oliver/progress.md before resuming)";
      console.log("Checkpoint: " + saved.action + hint);
    }
    if (transition) continue;
    for (const tier of ["strong", "medium", "light"] as const) {
      const pick = route(models, tier, saved?.excluded ?? exhausted);
      console.log(tier + ": " + (pick ? pick.id + " (" + classify(pick) + ")" : "verify availability in host"));
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));
}

try {
  main();
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  if (hook) console.log(JSON.stringify({ decision: "block", reason }));
  else {
    console.error(reason);
    process.exitCode = 1;
  }
}
