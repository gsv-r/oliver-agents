import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { install, doctor } from "../src/setup.ts";
import * as requirements from "../src/requirements";
import { configFile, preferences } from "../src/preferences";
import { paths } from "../src/files";
import { parse } from "smol-toml";
import { pathToFileURL } from "node:url";

const url = "https://mcp.context7.com/mcp";
const configs = {
  codex: [".codex/config.toml", `model = "user-choice"\n[mcp_servers.context7]\nurl = "${url}"\n`],
  claude: [".claude.json", JSON.stringify({
    theme: "user-choice", mcpServers: { context7: { type: "http", url } },
  })],
  opencode: [".config/opencode/opencode.json", JSON.stringify({
    theme: "user-choice", mcp: { context7: { type: "remote", url } },
  })],
} as const;

const skills = [
  "using-superpowers", "writing-plans", "test-driven-development", "graphify",
  "frontend-design", "web-design-guidelines", "agentic-eval", "code-security",
];
const run = (_command: string, _args: string[]) => true;
const read = (path: string) => readFileSync(path, "utf8");

for (const cli of ["codex", "claude", "opencode"] as const) {
  describe(cli, () => {
    let home: string;
    afterEach(() => rmSync(home, { recursive: true, force: true }));

    function fixture() {
      home = mkdtempSync(join(tmpdir(), "oliver-test-"));
      const bundle = join(home, "fixture.js");
      writeFileSync(bundle, "// fixture");
      const [file, content] = configs[cli];
      const config = join(home, file);
      mkdirSync(dirname(config), { recursive: true });
      writeFileSync(config, content);
      const root = cli === "claude" ? ".claude" : ".agents";
      const skill = (name: string) => join(home, root, "skills", name, "SKILL.md");
      for (const name of skills) {
        mkdirSync(dirname(skill(name)), { recursive: true });
        writeFileSync(skill(name), `---
name: ${name}
description: Use when the current task requires ${name} expertise.
---
# ${name}
Review the project requirements and record evidence for each completed check.
`);
      }
      const setup = () => install(cli, home, bundle, run);
      const check = () => doctor(cli, home, run);
      setup();
      expect(check()).toEqual([]);
      return { config, skill, setup, check, bundle };
    }

    const pinned = { codex: "gpt-6.3-astra", claude: "claude-opus-4-6", opencode: "openai/gpt-6.3-astra" }[cli];
    function bind(entries: unknown[]) {
      writeFileSync(join(home, ".oliver/models.json"), JSON.stringify({ [cli]: entries }));
    }

    test("doctor detects runtime drift and installation repairs it", () => {
      const { setup, check, bundle } = fixture();
      const { runtime } = paths(cli, home);
      writeFileSync(runtime, "// changed");
      expect(check()).toContain("Oliver runtime");
      setup();
      expect(read(runtime)).toBe(read(bundle));
      expect(check()).toEqual([]);
      unlinkSync(runtime + ".sha256");
      expect(check()).toContain("Oliver runtime");
      setup();
      expect(check()).toEqual([]);
      writeFileSync(bundle, "// updated package");
      expect(doctor(cli, home, run, bundle)).toContain("Oliver runtime");
      setup();
      expect(doctor(cli, home, run, bundle)).toEqual([]);
    });

    if (cli === "codex") test("doctor without a target reports a deleted runtime", () => {
      fixture();
      unlinkSync(paths(cli, home).runtime);
      const result = Bun.spawnSync([process.execPath, "src/oliver.ts", "doctor"], {
        env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex") },
      });
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toMatch(/codex: .*Oliver runtime/);
    });

    test("the orchestrator can recover quota across separate doctor processes", () => {
      const { skill } = fixture();
      const alternate = { codex: "gpt-6.2-astra", claude: "claude-opus-4-7", opencode: "other/gpt-6.3-astra" }[cli];
      bind([{ id: pinned }, { id: alternate }]);
      const project = join(home, "project");
      const file = join(project, ".oliver/progress.md");
      const agent = "oliver-planner";
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, [
        "+++", `cli = "${cli}"`, `agent = "${agent}"`, 'status = "active"',
        'tier = "strong"', `model = "${pinned}"`, "+++", "PRIVATE",
      ].join("\n"));
      // Keep each process independent of the machine's Graphify and provider installations.
      const preload = join(home, "probe.ts");
      writeFileSync(preload, `
        const host = require("node:child_process");
        host.spawnSync = (cmd, args) => ({ status: cmd === "graphify" && args[0] === "--version" ? 0 : 1 });
        host.execFileSync = () => "";
      `);
      function runDoctor(...args: string[]) {
        const field = cli === "codex" ? "agent_type" : "subagent_type";
        const event = { cwd: project, tool_input: { [field]: agent, model: cli === "claude" ? "opus" : alternate } };
        const result = Bun.spawnSync([process.execPath, "--preload", preload, join(import.meta.dir, "../src/oliver.ts"),
          "doctor", cli, ...args], {
          stdin: Buffer.from(JSON.stringify(event)),
          cwd: project, env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"),
            CLAUDE_CONFIG_DIR: "", XDG_CONFIG_HOME: join(home, ".config"), OLIVER_EXHAUSTED: "",
            ANTHROPIC_DEFAULT_OPUS_MODEL: alternate, ANTHROPIC_DEFAULT_SONNET_MODEL: "", ANTHROPIC_DEFAULT_HAIKU_MODEL: "",
            ANTHROPIC_DEFAULT_FABLE_MODEL: "", CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "0" },
        });
        const output = result.stdout.toString() + result.stderr.toString();
        expect(output).not.toContain("PRIVATE");
        return { exit: result.exitCode, output };
      }
      expect(runDoctor("--quota", agent, pinned).output).toContain("Checkpoint: reassign " + alternate);
      const waiting = read(file);
      expect(runDoctor().output).toContain("Checkpoint: reassign " + alternate);
      expect(runDoctor("--delegate").output).toContain("before delegating");
      expect(read(file)).toBe(waiting);
      const path = skill("agentic-eval");
      const content = read(path);
      unlinkSync(path);
      expect(runDoctor("--resume", agent, pinned, alternate).exit).toBe(1);
      expect(read(file)).toBe(waiting);
      writeFileSync(path, content);
      expect(runDoctor("--resume", agent, pinned, alternate).exit).toBe(0);
      expect(runDoctor().output).toContain("Checkpoint: resume " + alternate);
      expect(runDoctor("--delegate")).toEqual({ exit: 0, output: "" });
      expect(runDoctor("--quota", agent, alternate).output).toContain("Checkpoint: pause");
      expect(runDoctor("--delegate").output).toContain("before delegating");
      expect(read(file)).toContain("PRIVATE");
    });

    if (cli === "opencode") test("the plugin checks the profile or inherited session model before launching Oliver agents", async () => {
      fixture();
      const { runtime, plugin } = paths(cli, home);
      const stub = join(home, "node_modules/@opencode/plugin");
      mkdirSync(stub, { recursive: true });
      writeFileSync(join(stub, "index.js"), "export const Plugin = { define: value => value }");
      writeFileSync(runtime, `
        import { readFileSync } from "node:fs";
        const event = JSON.parse(readFileSync(0, "utf8"));
        if (event.tool_input.model.endsWith("luna")) process.exit(3);
        if (event.tool_input.model !== "openai/gpt-6.3-astra") process.exit(1);
      `);
      const api = (await import(pathToFileURL(plugin).href)).default;
      const model = { providerID: "openai", id: "gpt-6.3-astra" };
      let profile: typeof model | undefined;
      let before: (event: { tool: string; sessionID: string; input: { agent: string; model?: string } }) => Promise<void> = async () => {};
      let evaluate!: (event: { action: string; resources: string[]; effect: string }) => Promise<void>;
      await api.setup({
        location: { directory: home },
        agent: { get: () => ({ model: profile }) },
        session: { hook() {}, get: () => ({ model }) },
        tool: { hook: (name: string, fn: typeof before) => {
          expect(name).toBe("execute.before");
          before = fn;
        } },
        permission: { hook: (_: string, fn: typeof evaluate) => { evaluate = fn; } },
      });
      async function effect(agent: string) {
        const event = { action: "subagent", resources: [agent], effect: "ask" };
        await evaluate(event);
        return event.effect;
      }
      // OpenCode omits the explicit override from its permission evaluation.
      const launch = async (id?: string, agent = "oliver-developer", tool = "subagent") =>
        before({ tool, sessionID: "parent", input: { agent, model: id } });
      await expect(launch("other/model")).rejects.toThrow(/model/i);
      await launch("other/model", "explore");
      await launch("other/model", "oliver-developer", "read");
      profile = model;
      await launch();
      await launch("openai/gpt-6.3-astra");
      await expect(launch("openai/gpt-6-luna")).rejects.toThrow(/model/i);
      await expect(launch("another/gpt-6.3-astra")).rejects.toThrow(/model/i);
      profile = undefined;
      expect(await effect("oliver-developer")).toBe("ask");
      profile = { ...model, id: "gpt-6-luna" };
      expect(await effect("oliver-developer")).toBe("deny");
      const denial = {action:"subagent", resources:["oliver-developer"], effect:"ask", message:""};
      await evaluate(denial);
      expect(denial.message).toContain("approve opencode");
      expect(await effect("explore")).toBe("ask");
    });

    if (cli !== "opencode") test("keeps user tool hooks and repairs a missing delegation guard", () => {
      const { setup, check } = fixture();
      const { hook } = paths(cli, home);
      const custom = { matcher: "Bash", hooks: [{ type: "command", command: "audit" }] };
      const settings = JSON.parse(read(hook));
      settings.hooks.PreToolUse = [custom];
      writeFileSync(hook, JSON.stringify(settings));
      expect(check()).toContain("PreToolUse gate");
      setup();
      setup();
      const rules = JSON.parse(read(hook)).hooks.PreToolUse;
      expect(rules).toHaveLength(2);
      expect(rules[0]).toEqual(custom);
      expect(new RegExp(rules[1].matcher).test(cli === "codex" ? "spawn_agent" : "Agent")).toBeTrue();
      expect(check()).toEqual([]);
    });

    if (cli === "codex") test("Codex guards the collaboration tool and upgrades the old delegation matcher", () => {
      const { setup, check } = fixture();
      const { hook } = paths(cli, home);
      const settings = JSON.parse(read(hook));
      const rules = settings.hooks.PreToolUse;
      const tool = "collaborationspawn_agent";
      expect(new RegExp(rules[0].matcher).test(tool)).toBeTrue();
      rules[0].matcher = "^(spawn_agent|Agent)$";
      writeFileSync(hook, JSON.stringify(settings));
      expect(check()).toContain("PreToolUse gate");
      setup();
      const upgraded = JSON.parse(read(hook)).hooks.PreToolUse;
      expect(upgraded).toHaveLength(1);
      const matcher = new RegExp(upgraded[0].matcher);
      for (const name of [tool, "spawn_agent", "Agent"]) expect(matcher.test(name)).toBeTrue();
      for (const name of ["collaborationwait_agent", "other_spawn_agent"]) expect(matcher.test(name)).toBeFalse();
      expect(check()).toEqual([]);
    });

    if (cli === "codex") test("doctor requires a synchronous Codex model confirmation hook and repairs it", () => {
      const { setup, check } = fixture();
      const { hook } = paths(cli, home);
      const settings = JSON.parse(read(hook));
      delete settings.hooks.SubagentStart;
      writeFileSync(hook, JSON.stringify(settings));
      expect(check()).toContain("SubagentStart gate");
      setup();
      setup();
      const rules = JSON.parse(read(hook)).hooks.SubagentStart;
      expect(rules).toHaveLength(1);
      expect(new RegExp(rules[0].matcher).test("oliver-planner")).toBeTrue();
      expect(new RegExp(rules[0].matcher).test("explorer")).toBeFalse();
      expect(check()).toEqual([]);
    });

    if (cli === "codex") test("Codex gives a child model evidence only when the runtime matches its current assignment", () => {
      const { setup } = fixture();
      bind([{ id: pinned, roles: ["planner"] }]);
      setup();
      const cwd = join(home, "project");
      mkdirSync(join(cwd, ".oliver"), { recursive: true });
      const file = join(cwd, ".oliver/progress.md");
      writeFileSync(file, [
        "+++", 'cli = "codex"', 'agent = "oliver-planner"', 'status = "active"',
        'tier = "strong"', `model = "${pinned}"`, "+++", "PRIVATE",
      ].join("\n"));
      function start(model?: string, agent_type = "oliver-planner") {
        const result = Bun.spawnSync([process.execPath, "src/oliver.ts", "doctor", cli, "--start"], {
          env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"), OLIVER_EXHAUSTED: "" },
          stdin: Buffer.from(JSON.stringify({ cwd, model, agent_type, hook_event_name: "SubagentStart", agent_id: "child" })),
        });
        expect(result.exitCode).toBe(0);
        const output = result.stdout.toString();
        expect(output).not.toContain("PRIVATE");
        if (!output) return "";
        const hook = JSON.parse(output).hookSpecificOutput;
        expect(hook.hookEventName).toBe("SubagentStart");
        return hook.additionalContext;
      }
      expect(start(pinned)).toContain(pinned);
      expect(start("gpt-6-luna")).toMatch(/stop/i);
      expect(start()).toMatch(/stop/i);
      expect(start(pinned, "explorer")).toBe("");
      writeFileSync(file, read(file).replace("active", "paused"));
      expect(start(pinned)).toMatch(/stop/i);
    });

    test("delegation hook permits matching assignments and denies mismatches without leaking prompts", () => {
      const { setup } = fixture();
      bind([{ id: pinned, roles: ["developer"] }]);
      setup();
      const project = join(home, "project");
      mkdirSync(join(project, ".oliver"), { recursive: true });
      writeFileSync(join(project, ".oliver/progress.md"), [
        "+++", `cli = "${cli}"`, 'agent = "oliver-developer"', 'status = "active"',
        'tier = "strong"', `model = "${pinned}"`, "+++",
      ].join("\n"));
      function dispatch(model?: string) {
        const field = cli === "codex" ? "agent_type" : "subagent_type";
        const event = { cwd: project, tool_input: { [field]: "oliver-developer", model, prompt: "PRIVATE" } };
        const result = Bun.spawnSync([process.execPath, "src/oliver.ts", "doctor", cli, "--delegate"], {
          env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"),
            CLAUDE_CONFIG_DIR: join(home, ".claude"), XDG_CONFIG_HOME: join(home, ".config"), OLIVER_EXHAUSTED: "" },
          stdin: Buffer.from(JSON.stringify(event)), stdout: "pipe", stderr: "pipe",
        });
        expect(result.stderr.toString() + result.stdout.toString()).not.toContain("PRIVATE");
        return result;
      }
      const ok = dispatch(cli === "claude" ? undefined : pinned);
      expect(ok.exitCode).toBe(0);
      expect(ok.stdout.toString()).toBe("");
      const bad = dispatch("other");
      if (cli === "opencode") expect(bad.exitCode).toBe(1);
      else expect(JSON.parse(bad.stdout.toString()).hookSpecificOutput).toMatchObject({
        hookEventName: "PreToolUse", permissionDecision: "deny"
      });
      // A profile edited after the prompt gate may override the requested model.
      const file = join(paths(cli, home).root, "agents", "oliver-developer." + (cli === "codex" ? "toml" : "md"));
      writeFileSync(file, read(file).replace(pinned, "unexpected-model"));
      const drift = dispatch(cli === "claude" ? undefined : pinned);
      if (cli === "opencode") expect(drift.exitCode).toBe(1);
      else expect(drift.stdout.toString()).toContain('"permissionDecision":"deny"');
    });

    test("install binds only selected specialists and doctor detects stale model assignments", () => {
      const { setup, check } = fixture();
      const dir = join(paths(cli, home).root, "agents");
      const model = (role: string) => cli === "codex"
        ? parse(read(join(dir, role + ".toml"))).model
        : read(join(dir, role + ".md")).match(/^model: "(.+)"$/m)?.[1];
      bind([{ id: pinned, roles: ["planner", "architect"] }]);
      expect(check().join(" ")).toContain("oliver-planner");
      setup();
      expect(check()).toEqual([]);
      expect(model("oliver-planner")).toBe(pinned);
      expect(model("oliver-architect")).toBe(pinned);
      expect(model("oliver-developer")).toBeUndefined();
      expect(model("oliver")).toBeUndefined();
      bind([]);
      setup();
      expect(model("oliver-planner")).toBeUndefined();
    });

    test("unsafe or ambiguous bindings fail before altering existing profiles", () => {
      const { setup } = fixture();
      const dir = join(paths(cli, home).root, "agents");
      const planner = join(dir, "oliver-planner." + (cli === "codex" ? "toml" : "md"));
      const original = read(planner);
      const entry = { id: pinned, roles: ["planner"] };
      for (const entries of [
        [{ ...entry, free: "true" }], [{ ...entry, tier: "invalid" }],
        [{ ...entry, id: "inherit" }], [{ ...entry, id: pinned + "\nextra: true" }],
        [{ ...entry, roles: ["unknown"] }], [{ ...entry, roles: ["oliver"] }],
        [entry, entry],
      ]) {
        bind(entries);
        expect(setup).toThrow();
        expect(read(planner)).toBe(original);
      }
    });

    test("reinstall restores the entire team from a partial legacy profile", () => {
      const { bundle, check, setup } = fixture();
      const file = configFile(cli, home);
      const legacy = JSON.stringify({ agents: ["planner"], git: "ask" });
      writeFileSync(file, legacy);
      const folder = join(paths(cli, home).root, "agents");
      const profiles = () => readdirSync(folder).filter(f => /\.(md|toml)$/.test(f));
      expect(profiles()).toHaveLength(11);
      const tester = profiles().find(f => f.startsWith("oliver-tester."))!;
      unlinkSync(join(folder, tester));
      expect(check().join(" ")).toContain("oliver-tester");
      install(cli, home, bundle, () => false);
      expect(read(file)).toBe(legacy);
      setup();
      expect(profiles()).toHaveLength(11);
      expect(check()).toEqual([]);
      expect(JSON.parse(read(file))).not.toHaveProperty("agents");
      expect(preferences(cli, home).git).toBe("ask");
    });

    test("reinstall preserves user preferences and produces stable files", () => {
      const { config, setup, check } = fixture();
      const snapshot = () => readdirSync(home, { recursive: true, encoding: "utf8" })
        .map(file => join(home, file))
        .filter(path => statSync(path).isFile())
        .sort().map(path => [path, read(path)]);
      const first = snapshot();
      setup();
      expect(check()).toEqual([]);
      expect(read(config)).toContain("user-choice");
      expect(snapshot()).toEqual(first);
    });

    test("detects missing skill files even when their directories remain", () => {
      const { skill, check } = fixture();
      for (const name of skills) {
        const path = skill(name);
        const saved = read(path);
        unlinkSync(path);
        expect(check().length).toBeGreaterThan(0);
        writeFileSync(path, saved);
        expect(check()).toEqual([]);
      }
    });

    test("reinstall restores the missing planner", () => {
      const { setup, check } = fixture();
      const planner = readdirSync(home, { recursive: true, encoding: "utf8" })
        .find(file => /^oliver-planner\.(md|toml)$/.test(basename(file)));
      expect(planner).toBeDefined();
      const path = join(home, planner!);
      const original = read(path);
      unlinkSync(path);
      expect(check().join(" ")).toMatch(/planner/i);
      setup();
      expect(read(path)).toBe(original);
      expect(check()).toEqual([]);
    });

    if (cli === "codex") test("invalid Codex settings stay private in doctor and prompt errors", () => {
      const { config, setup } = fixture();
      writeFileSync(config, '[mcp_servers.context7]\napi_key = "PRIVATE_FIXTURE_UNCLOSED');
      for (const mode of [[], ["--hook"]]) {
        const result = Bun.spawnSync([process.execPath, "src/oliver.ts", "doctor", cli, ...mode], {
          env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: dirname(config) },
        });
        const output = result.stdout.toString() + result.stderr.toString();
        expect(output).not.toContain("PRIVATE_FIXTURE");
        expect(output).toContain("Invalid Codex configuration");
        if (mode.length) expect(JSON.parse(output).decision).toBe("block");
        else expect(result.exitCode).toBe(1);
      }
      expect(setup).toThrow("Invalid Codex configuration");
    });

    if (cli === "codex") test("Context7 OAuth reports the Codex login state separately from disk readiness", () => {
      const { config, check } = fixture();
      writeFileSync(config, read(config).replace(url, url + "/oauth"));
      expect(check()).toEqual([]);
      const entry = { name: "context7", enabled: true, transport: { url: url + "/oauth" } };
      const report = (auth_status: string, server = entry) => requirements.context7Status(cli, home, () =>
        JSON.stringify([{ ...entry, name: "other", auth_status: "o_auth" }, { ...server, auth_status }]));
      expect(report("not_logged_in")).toContain("codex mcp login context7");
      expect(report("o_auth")).toContain("Codex reports Context7 OAuth");
      expect(report("o_auth", { ...entry, enabled: false })).toContain("unverified");
      expect(report("o_auth", { ...entry, transport: { url: "https://example.invalid" } })).toContain("unverified");
      expect(report("unknown")).toContain("unverified");
      expect(requirements.context7Status(cli, home, () => "PRIVATE")).toContain("unverified");
      expect(requirements.context7Status(cli, home, () => { throw Error("PRIVATE"); })).not.toContain("PRIVATE");
    });

    test("existing non-OAuth configurations skip the Codex login probe", () => {
      fixture();
      let probes = 0;
      requirements.context7Status(cli, home, () => { probes++; return "[]"; });
      expect(probes).toBe(0);
    });

    test("rejects an unrelated endpoint registered as Context7", () => {
      const { config, check } = fixture();
      const saved = read(config);
      writeFileSync(config, saved.replace(url, "https://example.invalid/mcp"));
      expect(check().join(" ")).toMatch(/context7/i);
      writeFileSync(config, saved);
      expect(check()).toEqual([]);
    });

    test("a command mentioning the package does not prove Context7 is configured", () => {
      const { config, check } = fixture();
      const pkg = "@upstash/context7-mcp";
      function replace(command: string) {
        const entry = { command, args: [pkg] };
        const configText = cli === "codex"
          ? `[mcp_servers.context7]\ncommand = "${command}"\nargs = ["${pkg}"]\n`
          : JSON.stringify(cli === "claude" ? { mcpServers: { context7: entry } }
            : { default_agent: "oliver", mcp: { servers: {
                context7: { type: "local", command: [command, "-y", pkg] }
              } } });
        writeFileSync(config, configText);
      }
      replace("echo");
      expect(check()).toContain("context7 MCP");
      replace("npx");
      expect(check()).toEqual([]);
    });

    test("a broken gate cannot replace existing agent definitions", () => {
      const { setup } = fixture();
      const { hook, instructions, config } = paths(cli, home);
      const target = cli === "opencode" ? config : cli === "codex" ? instructions : hook;
      const agent = join(paths(cli, home).root, "agents", cli === "codex" ? "oliver.toml" : "oliver.md");
      writeFileSync(agent, "existing agent");
      writeFileSync(target, cli === "codex" ? "<!-- oliver-agents -->" : "{ bad json");
      expect(setup).toThrow();
      expect(read(agent)).toBe("existing agent");
    });

    if (cli !== "opencode") test("an asynchronous prompt hook cannot block a task", () => {
      const { check, setup } = fixture();
      const { hook } = paths(cli, home);
      const settings = JSON.parse(read(hook));
      settings.hooks.UserPromptSubmit[0].hooks[0].async = true;
      writeFileSync(hook, JSON.stringify(settings));
      expect(check()).toContain("UserPromptSubmit gate");
      setup();
      expect(check()).toEqual([]);
      expect(JSON.parse(read(hook)).hooks.UserPromptSubmit).toHaveLength(1);
    });

    test("requires a working Graphify executable and a non-empty skill", () => {
      const { skill, check } = fixture();
      expect(doctor(cli, home, () => false).join(" ")).toContain("graphifyy");
      writeFileSync(skill("code-security"), "---\nname: code-security\n---");
      expect(check()).toContain("code-security");
    });

    test("automatically requests targeted repair and blocks if it fails", () => {
      const { skill, check, bundle } = fixture();
      unlinkSync(skill("agentic-eval"));
      const commands: string[] = [];
      install(cli, home, bundle, (cmd, args) => {
        if (cmd === "graphify") return true;
        commands.push([cmd, ...args].join(" "));
        return false;
      });
      expect(commands).toEqual([
        "npx -y skills add github/awesome-copilot --skill agentic-eval -g -a " +
        (cli === "claude" ? "claude-code" : cli) + " --copy -y"
      ]);
      expect(check()).toEqual(["agentic-eval"]);
    });

    test("validates the default agent and the prompt gate", () => {
      const { config, setup, check } = fixture();
      const file = cli === "codex" ? join(home, ".codex/AGENTS.md")
        : cli === "claude" ? join(home, ".claude/settings.json") : config;
      const key = cli === "claude" ? "agent" : "default_agent";
      if (cli === "codex") writeFileSync(file, "Keep my global instructions.");
      else writeFileSync(file, JSON.stringify({ ...JSON.parse(read(file)), [key]: "other" }));
      expect(check().length).toBeGreaterThan(0);
      setup();
      if (cli === "codex") expect(read(file)).toContain("Keep my global instructions.");
      expect(check()).toEqual([]);
      const gate = cli === "opencode" ? join(home, ".config/opencode/plugins/oliver.js")
        : cli === "codex" ? join(home, ".codex/hooks.json") : file;
      unlinkSync(gate);
      expect(check().join(" ")).toContain("gate");
    });

    test("does not activate a new default after a failed download", () => {
      home = mkdtempSync(join(tmpdir(), "oliver-test-"));
      const bundle = join(home, "fixture.js");
      writeFileSync(bundle, "// fixture");
      const calls: string[] = [];
      install(cli, home, bundle, (cmd, args) => {
        calls.push([cmd, ...args].join(" "));
        return false;
      });
      expect(calls.filter(line => line.startsWith("npx -y skills add "))).toHaveLength(6);
      expect(calls).toContain("npx -y ctx7 setup --mcp --oauth --" + cli + " -y");
      expect(calls.some(line => line.endsWith("install graphifyy"))).toBeTrue();
      expect(readdirSync(home)).toEqual(["fixture.js"]);
      expect(doctor(cli, home, () => false)).toContain("context7 MCP");
    });

    if (cli !== "opencode") test("requires all core Superpowers skills in the enabled plugin", () => {
      const { config, skill, check } = fixture();
      const { root, settings } = paths(cli, home);
      const plugin = (name: string) => join(root, "plugins/cache/market/superpowers/1.0/skills", name, "SKILL.md");
      const setEnabled = (enabled: boolean) => {
        if (cli === "codex") {
          writeFileSync(config, configs.codex[1] + `\n[plugins."superpowers@market"]\nenabled = ${enabled}\n`);
        } else {
          writeFileSync(settings, JSON.stringify({
            ...JSON.parse(read(settings)), enabledPlugins: { "superpowers@market": enabled }
          }));
        }
      };
      const core = ["using-superpowers", "writing-plans", "test-driven-development"];
      for (const name of core) {
        mkdirSync(dirname(plugin(name)), { recursive: true });
        writeFileSync(plugin(name), read(skill(name)));
        unlinkSync(skill(name));
      }
      setEnabled(true);
      expect(check()).toEqual([]);
      for (const name of core) {
        const saved = read(plugin(name));
        unlinkSync(plugin(name));
        expect(check()).toContain("superpowers");
        writeFileSync(plugin(name), saved);
      }
      setEnabled(false);
      expect(check()).toContain("superpowers");
    });

    if (cli === "opencode") test("preserves JSONC comments during Context7 migration", () => {
      const { config, setup, check } = fixture();
      const jsonc = config + "c";
      writeFileSync(jsonc, "// keep this comment\n" + configs.opencode[1]);
      setup();
      expect(check()).toEqual([]);
      expect(read(jsonc)).toContain("// keep this comment");
      expect(read(jsonc)).toContain('"servers"');
    });
  });
}
