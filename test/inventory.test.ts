import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inventory } from "../src/inventory";
import { classify } from "../src/routing";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "oliver-inventory-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

test("missing OpenCode executable leaves only verified models", () => {
  const previous = process.env.PATH;
  try {
    process.env.PATH = home;
    expect(inventory("opencode", home)).toEqual([]);
    const verified = [{ id: "custom/local", tier: "light" as const, free: true }];
    fixture(".oliver", "models.json", { opencode: verified });
    expect(inventory("opencode", home)).toEqual(verified);
  } finally {
    if (previous === undefined) delete process.env.PATH;
    else process.env.PATH = previous;
  }
});

function fixture(dir: string, file: string, data: unknown) {
  mkdirSync(join(home, dir), { recursive: true });
  writeFileSync(join(home, dir, file), JSON.stringify(data));
}

test("Codex includes only listed models and applies verified overrides by ID", () => {
  expect(inventory("codex", home)).toEqual([]);
  fixture(".codex", "models_cache.json", { models: [
    { slug: "gpt-6.2-astra", visibility: "list" },
    { slug: "hidden", visibility: "hide" },
    { slug: "gpt-6.1-sol" }, { slug: "gpt-5.6-luna" }, null,
  ] });
  expect(inventory("codex", home).map(classify)).toEqual(["strong", "medium", "light"]);
  fixture(".oliver", "models.json", {
    codex: [{ id: "gpt-6.1-sol", tier: "light" }, { id: "local", tier: "medium", free: true }],
    claude: [{ id: "other" }],
  });
  expect(inventory("codex", home)).toEqual([
    { id: "gpt-6.2-astra" }, { id: "gpt-6.1-sol", tier: "light" },
    { id: "gpt-5.6-luna" }, { id: "local", tier: "medium", free: true },
  ]);
});

test("Claude combines settings with environment models and recognizes dated IDs", () => {
  fixture(".claude", "settings.json", { model: "claude-sonnet-4-5-20250929" });
  const key = "ANTHROPIC_DEFAULT_FIXTURE_MODEL";
  const previous = process.env[key];
  try {
    process.env[key] = "claude-opus-4-7";
    const models = inventory("claude", home);
    expect(models.map(classify)).toContain("medium");
    expect(models).toContainEqual({ id: "claude-opus-4-7" });
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});

test("Claude includes model variants from settings without collecting unrelated values", () => {
  fixture(".claude", "settings.json", { availableModels: ["company/large"], env: {
    ANTHROPIC_MODEL: "custom/current", CLAUDE_CODE_SUBAGENT_MODEL: "custom/agent",
    ANTHROPIC_DEFAULT_HAIKU_MODEL: "custom/small", OTHER_KEY: "unrelated",
  } });
  const ids = inventory("claude", home).map(model => model.id);
  for (const id of ["company/large", "custom/current", "custom/agent", "custom/small"]) expect(ids).toContain(id);
  expect(ids).not.toContain("unrelated");
});

test("unbound manual entries must also be valid and unique", () => {
  for (const codex of [[{ id: "a" }, { id: "a" }], [{ id: "bad id" }], [{ id: "a", tier: "wrong" }]]) {
    fixture(".oliver", "models.json", { codex });
    expect(() => inventory("codex", home)).toThrow();
  }
});

test.if(process.platform === "win32")("OpenCode supports the Windows command shim", () => {
  const previous = process.env.PATH;
  try {
    process.env.PATH = home;
    writeFileSync(join(home, "opencode.cmd"), "@echo off\r\nif \"%*\"==\"models --standalone\" echo vendor/fixture\r\n");
    expect(inventory("opencode", home)).toEqual([{ id: "vendor/fixture" }]);
  } finally {
    if (previous === undefined) delete process.env.PATH;
    else process.env.PATH = previous;
  }
});
