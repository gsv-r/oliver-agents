import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { paths, write, type Run } from "../src/files.ts";
import * as api from "../src/requirements.ts";

const prefs = { agents: [], ponytail: true, playwright: true, frontendSkill: "design-kit",
  context7: false, permissions: "routine", git: "local", remote: "ask" } as const;
let home: string;
afterEach(() => rmSync(home, { recursive: true, force: true }));

test("discover local Graphify and provision only requested extras", () => {
  home = mkdtempSync(join(tmpdir(), "requirements-"));
  const local = join(home, ".local/oliver-graphify", process.platform === "win32" ? "Scripts/graphify.exe" : "bin/graphify");
  write(local, "fixture");
  const calls: string[][] = [];
  const run: Run = (cmd, args) => {
    calls.push([cmd, ...args]);
    return cmd === local || cmd === "npm";
  };
  const options = { ...prefs, agents: [] };
  const missing = api.requirements("codex", home, run, options);
  expect(missing).not.toContain("graphifyy executable");
  expect(missing).not.toContain("context7 MCP");
  expect(missing).toContain("design-kit");
  expect(missing).toContain("ponytail");
  expect(missing.join(" ")).toContain("Playwright");
  api.provision("codex", home, run, options);
  expect(calls.flat()).toContain("dietrichgebert/ponytail");
  expect(calls.flat()).toContain("chromium");
  expect(calls.flat()).not.toContain("ctx7");
  expect(calls.flat()).not.toContain("design-kit");
  for (const name of ["design-kit", "ponytail"]) {
    write(join(home, ".agents/skills", name, "SKILL.md"), "---\nname: " + name + "\ndescription: example\n---\nInstructions");
  }
  const ready = api.requirements("codex", home, () => true, options);
  expect(ready).not.toContain("design-kit");
  expect(ready).not.toContain("ponytail");
  expect(ready.join(" ")).not.toContain("Playwright");
});

test("interactive login skips known credentials and reports failed commands", () => {
  home = mkdtempSync(join(tmpdir(), "login-"));
  const calls: string[] = [];
  const run: Run = (cmd, args) => { calls.push([cmd, ...args].join(" ")); return false; };
  api.loginContext7("codex", home, run, "Codex reports Context7 OAuth credentials.");
  expect(api.loginContext7("claude", home, run)).toContain("/mcp");
  expect(calls).toEqual([]);
  expect(api.loginContext7("codex", home, run, "Context7 login required.")).toContain("codex mcp login context7");
  write(paths("opencode", home).config, JSON.stringify({
    mcp: { servers: { context7: { url: "https://mcp.context7.com/mcp/oauth" } } },
  }));
  const connected = api.context7Status("opencode", home, () => "✓ context7 connected");
  expect(connected).toContain("connected");
  api.loginContext7("opencode", home, run, connected);
  expect(api.loginContext7("opencode", home, run, "unverified")).toContain("opencode mcp auth context7");
  expect(calls).toEqual(["codex mcp login context7", "opencode mcp auth context7"]);
});
