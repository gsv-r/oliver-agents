import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "smol-toml";
import { backup, json, paths, read, update, type Cli, type Run } from "./files.ts";

const superpowersCore = ["using-superpowers", "writing-plans", "test-driven-development"];
const sources: Record<string, string> = {
  superpowers: "obra/superpowers",
  graphify: "Graphify-Labs/graphify",
  "frontend-design": "anthropics/skills",
  "web-design-guidelines": "vercel-labs/agent-skills",
  "agentic-eval": "github/awesome-copilot",
  "code-security": "semgrep/skills",
};

function validSkill(dir: string, name: string) {
  const text = read(join(dir, name, "SKILL.md"));
  const parts = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n([\s\S]+)$/.exec(text);
  return !!parts && !!parts[2].trim() && /^description:\s*\S/m.test(parts[1])
    && /^name:\s*["']?([^"'\s]+)/m.exec(parts[1])?.[1] === name;
}

function codexConfig(file: string) {
  const text = read(file);
  try {
    return parse(text);
  } catch {
    // TOML parser diagnostics include source lines that can contain credentials.
    throw new Error("Invalid Codex configuration: " + file);
  }
}

function superpowersPlugin(cli: Cli, home: string) {
  const { root, config, settings } = paths(cli, home);
  if (cli === "opencode") {
    const plugins = json(config).plugins;
    return Array.isArray(plugins) && plugins.some(item =>
      /^(?:git\+)?https:\/\/github\.com\/obra\/superpowers(?:\.git)?(?:#.*)?$/.test(item));
  }
  const plugins = cli === "claude" ? json(settings).enabledPlugins
    : codexConfig(config).plugins as Record<string, { enabled: boolean }> | undefined;
  for (const id of Object.keys(plugins ?? {})) {
    if (!/^superpowers@[\w.-]+$/.test(id)) continue;
    if (cli === "claude" ? plugins[id] !== true : plugins[id]?.enabled !== true) continue;
    const store = join(root, "plugins/cache", id.slice("superpowers@".length), "superpowers");
    if (existsSync(store) && readdirSync(store).some(v =>
      superpowersCore.every(name => validSkill(join(store, v, "skills"), name)))) return true;
  }
  return false;
}

function missingSkills(cli: Cli, home: string) {
  const dirs = [join(paths(cli, home).root, "skills")];
  if (cli !== "claude") dirs.push(join(home, ".agents/skills"));
  if (cli === "opencode") dirs.push(join(home, ".claude/skills"));
  const has = (name: string) => dirs.some(dir => validSkill(dir, name));
  return Object.keys(sources).filter(name => name === "superpowers"
    ? !superpowersCore.every(has) && !superpowersPlugin(cli, home)
    : !has(name));
}

function context7(cli: Cli, home: string) {
  const { config } = paths(cli, home);
  const servers = cli === "codex" ? codexConfig(config).mcp_servers
    : cli === "claude" ? json(config).mcpServers : json(config).mcp?.servers;
  const entry = servers?.context7;
  if (!entry || entry.enabled === false || entry.disabled === true) return false;
  if (entry.url) return /^https:\/\/mcp\.context7\.com\/mcp(?:\/oauth)?\/?$/.test(entry.url)
    && (cli !== "opencode" || entry.type === "remote");
  if (cli === "opencode" && entry.type !== "local") return false;
  const command = cli === "opencode" ? entry.command
    : [entry.command, ...(Array.isArray(entry.args) ? entry.args : [])];
  if (!Array.isArray(command) || typeof command[0] !== "string") return false;
  const runner = command[0].split(/[\\/]/).pop() ?? "";
  if (!/^(npx|bunx)(?:\.cmd|\.exe)?$/i.test(runner)) return false;
  const pkg = command.slice(1).find(arg => !["-y", "--yes", "--bun"].includes(arg));
  return typeof pkg === "string" && /^@upstash\/context7-mcp(?:@[^\s]+)?$/.test(pkg);
}

// Interactive diagnostics only. Prompt hooks must stay local and never launch a second CLI.
export function context7Status(cli: Cli, home: string, list = () =>
  execFileSync("codex", ["mcp", "list", "--json"], {
    cwd: home, encoding: "utf8", timeout: 10_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
  })) {
  const fallback = "Context7 authentication unverified. Confirm access in the host.";
  if (cli !== "codex") return fallback;
  const servers = codexConfig(paths(cli, home).config).mcp_servers as Record<string, { url?: string }> | undefined;
  const url = servers?.context7?.url;
  if (!url || !/^https:\/\/mcp\.context7\.com\/mcp\/oauth\/?$/.test(url)) return fallback;
  try {
    const entries = JSON.parse(list());
    if (!Array.isArray(entries)) return fallback;
    const entry = entries.find(item => item?.name === "context7");
    if (entry?.enabled !== true || entry.transport?.url !== url) return fallback;
    if (entry.auth_status === "not_logged_in") return "Context7 login required. Run codex mcp login context7.";
    if (entry.auth_status === "o_auth" || entry.auth_status === "oauth") return "Codex reports Context7 OAuth credentials.";
  } catch {
    // MCP output and errors can contain private configuration.
  }
  return fallback;
}

export function requirements(cli: Cli, home: string, run: Run): string[] {
  const missing = missingSkills(cli, home);
  if (!run("graphify", ["--version"])) missing.push("graphifyy executable");
  if (!context7(cli, home)) missing.push("context7 MCP");
  return missing;
}

export function provision(cli: Cli, home: string, run: Run) {
  if (cli === "codex") codexConfig(paths(cli, home).config);
  const target = cli === "claude" ? "claude-code" : cli;
  for (const name of missingSkills(cli, home)) {
    const skill = name === "superpowers" ? "*" : name;
    run("npx", ["-y", "skills", "add", sources[name], "--skill", skill, "-g", "-a", target, "--copy", "-y"]);
  }
  if (!run("graphify", ["--version"])) {
    if (run("uv", ["--version"])) run("uv", ["tool", "install", "graphifyy"]);
    else if (run("pipx", ["--version"])) run("pipx", ["install", "graphifyy"]);
    else run(process.platform === "win32" ? "python" : "python3", ["-m", "pip", "install", "graphifyy"]);
  }
  const { config, root } = paths(cli, home);
  if (!context7(cli, home)) {
    backup(config);
    backup(join(root, cli === "claude" ? "rules/context7.md" : "AGENTS.md"));
    if (cli !== "opencode" || !/^https:\/\/mcp\.context7\.com\/mcp/.test(json(config).mcp?.context7?.url)) {
      run("npx", ["-y", "ctx7", "setup", "--mcp", "--oauth", "--" + cli, "-y"]);
    }
    // ctx7 currently writes the old OpenCode schema. V2 nests entries in mcp.servers.
    if (cli === "opencode") {
      const plain = join(root, "opencode.json");
      const source = json(config).mcp?.context7 ? config : plain;
      const legacy = json(source).mcp?.context7;
      if (legacy?.type === "remote" && /^https:\/\/mcp\.context7\.com\/mcp/.test(legacy.url)) {
        const { enabled, ...server } = legacy;
        if (enabled === false) server.disabled = true;
        update(config, ["mcp", "servers", "context7"], server);
        update(source, ["mcp", "context7"], undefined);
      }
    }
  }
}
