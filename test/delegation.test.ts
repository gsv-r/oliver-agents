import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { checkDelegation } from "../src/delegation";
import type { Cli } from "../src/files";
import { agents } from "../src/setup";

let home: string;
let cwd: string;
const ids = { codex: "gpt-6.3-astra", claude: "claude-opus-4-6", opencode: "openai/gpt-6.3-astra" };
const agent = "oliver-developer";

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "oliver-delegate-"));
  cwd = join(home, "project");
  mkdirSync(join(home, ".oliver"));
  mkdirSync(join(cwd, ".oliver"), { recursive: true });
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

function prepare(cli: Cli, fixed = true, status = "active") {
  writeFileSync(join(home, ".oliver/models.json"), JSON.stringify({
    [cli]: [{ id: ids[cli], roles: fixed ? ["developer"] : [] }]
  }));
  for (const [file, body] of agents(cli, home)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
  }
  writeFileSync(join(cwd, ".oliver/progress.md"), [
    "+++", `cli = "${cli}"`, `agent = "${agent}"`, `status = "${status}"`,
    'tier = "strong"', `model = "${ids[cli]}"`, "+++",
  ].join("\n"));
}

function check(cli: Cli, model?: string, name = agent) {
  const field = cli === "codex" ? "agent_type" : "subagent_type";
  return checkDelegation(cli, home, { cwd, tool_input: { [field]: name, model } });
}

for (const cli of ["codex", "claude", "opencode"] as const) {
  test(`${cli} blocks mismatched, paused or unrecorded assignments and ignores unrelated agents`, () => {
    const model = cli === "claude" ? undefined : ids[cli];
    expect(check(cli, "other", "general")).toBeUndefined();
    expect(check(cli, model)).toBeTruthy();
    prepare(cli);
    expect(check(cli, model)).toBeUndefined();
    expect(check(cli, cli === "claude" ? "haiku" : "other")).toBeTruthy();
    expect(check(cli, model, "oliver-reviewer")).toBeTruthy();
    for (const status of ["paused", "quota", "completed"]) {
      prepare(cli, true, status);
      expect(check(cli, model)).toBeTruthy();
    }
  });
}

test("Codex requires an explicit model without a fixed profile", () => {
  prepare("codex", false);
  expect(check("codex")).toBeTruthy();
  expect(check("codex", ids.codex)).toBeUndefined();
  prepare("codex");
  expect(check("codex")).toBeUndefined();
});

test("Claude rejects alias overrides of a fixed model and implicit inheritance", () => {
  prepare("claude");
  expect(check("claude", "opus")).toBeTruthy();
  prepare("claude", false);
  expect(check("claude")).toBeTruthy();
});

test("Claude checks a forced global model against fixed and per-call assignments", () => {
  const keys = ["CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "ANTHROPIC_DEFAULT_OPUS_MODEL"];
  const previous = keys.map(key => process.env[key]);
  try {
    prepare("claude");
    process.env.CLAUDE_CODE_SUBAGENT_MODEL = "unassigned";
    process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE = "1";
    expect(check("claude")).toContain("CLAUDE_CODE_SUBAGENT_MODEL");
    expect(check("claude", undefined, "general")).toBeUndefined();
    process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE = "0";
    expect(check("claude")).toBeUndefined();
    process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE = "1";
    process.env.CLAUDE_CODE_SUBAGENT_MODEL = ids.claude;
    expect(check("claude")).toBeUndefined();
    process.env.CLAUDE_CODE_SUBAGENT_MODEL = "opus";
    delete process.env.ANTHROPIC_DEFAULT_OPUS_MODEL;
    expect(check("claude")).toBeTruthy();
    process.env.ANTHROPIC_DEFAULT_OPUS_MODEL = ids.claude;
    expect(check("claude")).toBeUndefined();
    prepare("claude", false);
    process.env.CLAUDE_CODE_SUBAGENT_MODEL = "unassigned";
    expect(check("claude", "opus")).toContain("CLAUDE_CODE_SUBAGENT_MODEL");
  } finally {
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
});

test("OpenCode must supply the effective native model even for a fixed profile", () => {
  prepare("opencode");
  expect(check("opencode")).toBeTruthy();
});

for (const cli of ["codex", "claude", "opencode"] as const) {
  test(`${cli} requires consent for light complex work and invalidates stale consent`, async () => {
    prepare(cli);
    const model = { id: ids[cli], tier: "light" as const, roles: ["developer"] };
    writeFileSync(join(home, ".oliver/models.json"), JSON.stringify({ [cli]: [model] }));
    const file = join(cwd, ".oliver/progress.md");
    const save = (id: string) => writeFileSync(file, [
      "+++", `cli = "${cli}"`, `agent = "${agent}"`, 'status = "active"', 'tier = "strong"',
      `model = "${model.id}"`, `task_id = "${id}"`, "approved = true", "+++",
    ].join("\n"));
    save("a");
    const launch = () => check(cli, cli === "claude" ? undefined : model.id);
    expect(launch()).toContain("oliver approve");
    const { requestApproval } = await import("../src/approval");
    const ask = () => requestApproval(cwd, cli, home, [model], []);
    const stale = ask();
    save("b");
    expect(stale.confirm).toThrow();
    expect(launch()).toBeTruthy();
    ask().confirm();
    expect(launch()).toBeUndefined();
    save("c");
    expect(launch()).toBeTruthy();
    expect(() => requestApproval(cwd, cli, home, [model], [model.id])).toThrow();
  });
}
