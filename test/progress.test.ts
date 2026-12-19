import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recovery, updateQuota } from "../src/progress";

let root: string;
let file: string;
const first = { id: "gpt-6.3-astra" };
const backup = { id: "gpt-6.2-astra" };
const models = [backup, first, { id: "gpt-6-luna" }, { id: "gpt-6.3-astra:free" }];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "oliver-resume-"));
  mkdirSync(join(root, ".oliver"));
  file = join(root, ".oliver", "progress.md");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function save(status: string, exhausted: string[] = []) {
  const text = [
    "+++", 'cli = "codex"', `status = "${status}"`, 'tier = "strong"',
    'model = "gpt-6.3-astra"', "exhausted = " + JSON.stringify(exhausted), "+++",
    "Next step: verify acceptance tests.",
  ].join("\r\n");
  writeFileSync(file, text);
  return text;
}

test("resume keeps an available assignment even if another capable model is listed first", () => {
  const original = save("active");
  expect(recovery(root, "codex", models)).toMatchObject({ action: "resume", model: first.id });
  expect(readFileSync(file, "utf8")).toBe(original);
});

test("a new session remembers exhausted IDs and never falls back to light or free for strong work", () => {
  save("quota");
  expect(recovery(root, "codex", models)).toEqual({
    action: "reassign", model: backup.id, excluded: [first.id]
  });
  expect(recovery(root, "codex", models, [backup.id]).action).toBe("pause");
  save("quota", [backup.id]);
  expect(recovery(root, "codex", models).action).toBe("pause");
});

test("a confirmed quota reset restores the assignment without mutating the saved state", () => {
  save("quota", [backup.id]);
  expect(recovery(root, "codex", models).action).toBe("pause");
  save("active", [backup.id]);
  expect(recovery(root, "codex", models)).toEqual({
    action: "resume", model: first.id, excluded: [backup.id]
  });
});

test("a specialist with a fixed model cannot be silently reassigned when its quota runs out", () => {
  const header = save("quota").replace("tier =", 'agent = "oliver-developer"\ntier =');
  writeFileSync(file, header);
  const pins = new Map([["developer", first.id]]);
  expect(recovery(root, "codex", models, [], { pins })).toEqual({ action: "pause", excluded: [first.id] });
  expect(recovery(root, "codex", models).action).toBe("reassign");
  writeFileSync(file, header.replace("quota", "active").replace(first.id, backup.id));
  expect(recovery(root, "codex", models, [], { pins }).action).toBe("review");
});

test("Claude quota recovery skips candidates that the specialist cannot launch", () => {
  const current = "claude-opus-4-6";
  const alternate = "claude-opus-4-7";
  const unused = "claude-opus-4-8";
  const saved = save("quota").replace("codex", "claude").replace(first.id, current)
    .replace("tier =", 'agent = "oliver-planner"\ntier =');
  writeFileSync(file, saved);
  const keys = ["ANTHROPIC_DEFAULT_OPUS_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "CLAUDE_CODE_SUBAGENT_MODEL"];
  const previous = keys.map(key => process.env[key]);
  try {
    process.env.ANTHROPIC_DEFAULT_OPUS_MODEL = alternate;
    process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE = "0";
    const available = [current, unused, alternate].map(id => ({ id }));
    expect(recovery(root, "claude", available)).toMatchObject({ action: "reassign", model: alternate });
    process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE = "1";
    process.env.CLAUDE_CODE_SUBAGENT_MODEL = current;
    expect(recovery(root, "claude", available).action).toBe("pause");
  } finally {
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
});

test("manual pauses and unavailable assignments require review", () => {
  save("paused");
  expect(recovery(root, "codex", models).action).toBe("pause");
  save("active");
  expect(recovery(root, "codex", [backup]).action).toBe("pause");
  expect(recovery(root, "codex", models, [first.id])).toMatchObject({ action: "reassign", model: backup.id });
});

test("no quota exclusions leak across projects, CLIs or completed tasks", () => {
  expect(recovery(root, "codex", models).action).toBe("none");
  save("quota", [backup.id]);
  expect(recovery(root, "claude", models).action).toBe("none");
  expect(recovery(join(root, "other"), "codex", models).action).toBe("none");
  save("completed", [backup.id]);
  expect(recovery(root, "codex", models).action).toBe("none");
});

test("legacy notes and broken headers require review without exposing the text", () => {
  for (const text of ["private task", "+++\nprivate task", '+++\ncli="codex"\ntier="invalid"\n+++\nprivate task']) {
    writeFileSync(file, text);
    const result = recovery(root, "codex", models);
    expect(result.action).toBe("review");
    expect(JSON.stringify(result)).not.toContain("private task");
  }
});

test("a delegation requires a checkpoint for that specialist and strong planning", () => {
  const header = save("active");
  const check = (agent: string) => recovery(root, "codex", models, [], { agent }).action;
  expect(check("oliver-planner")).toBe("review");
  const assigned = header.replace("tier =", 'agent = "oliver-planner"\ntier =');
  writeFileSync(file, assigned);
  expect(check("oliver-developer")).toBe("review");
  expect(check("oliver-planner")).toBe("resume");
  writeFileSync(file, assigned.replace("strong", "light").replace(first.id, "gpt-6-luna"));
  expect(check("oliver-planner")).toBe("review");
});

const agent = "oliver-planner";
function assigned(status = "active") {
  const text = "\uFEFF" + save(status).replace("tier =", 'agent = "oliver-planner"\r\ntier =')
    + "\r\n+++\r\nPrivate notes — keep these bytes.\n";
  writeFileSync(file, text);
  return text;
}

test("quota transitions preserve notes, survive restarts and stop at the last capable model", () => {
  const original = assigned();
  const failed = { agent, current: first.id };
  updateQuota(root, "codex", models, [], failed);
  const waiting = readFileSync(file, "utf8");
  expect(waiting).toContain('status = "quota"');
  expect(recovery(root, "codex", models)).toEqual({ action: "reassign", model: backup.id, excluded: [first.id] });
  updateQuota(root, "codex", models, [], failed);
  expect(readFileSync(file, "utf8")).toBe(waiting);
  updateQuota(root, "codex", models, [], { ...failed, confirmed: backup.id });
  expect(recovery(root, "codex", models)).toEqual({ action: "resume", model: backup.id, excluded: [first.id] });
  expect(() => updateQuota(root, "codex", models, [], failed)).toThrow();
  updateQuota(root, "codex", models, [], { agent, current: backup.id });
  expect(recovery(root, "codex", models)).toEqual({ action: "pause", excluded: [first.id, backup.id] });
  updateQuota(root, "codex", models, [], { agent, current: backup.id, confirmed: first.id });
  expect(recovery(root, "codex", models)).toEqual({ action: "resume", model: first.id, excluded: [backup.id] });
  const final = readFileSync(file, "utf8");
  expect(final.startsWith("\uFEFF+++\r\n")).toBeTrue();
  expect(final.slice(final.indexOf("Next step"))).toBe(original.slice(original.indexOf("Next step")));
});

test("quota writes reject unsafe candidates, manual pauses and stale assignments without changing the file", () => {
  const change = { agent, current: first.id, confirmed: backup.id };
  for (const status of ["active", "paused", "completed"]) {
    const before = assigned(status);
    expect(() => updateQuota(root, "codex", models, [], change)).toThrow();
    expect(readFileSync(file, "utf8")).toBe(before);
  }
  const waiting = assigned("quota");
  for (const confirmed of ["gpt-6-luna", "gpt-6.3-astra:free", "unknown"]) {
    expect(() => updateQuota(root, "codex", models, [], { ...change, confirmed })).toThrow();
  }
  expect(() => updateQuota(root, "codex", models, [backup.id], change)).toThrow();
  expect(() => updateQuota(root, "claude", models, [], change)).toThrow();
  expect(() => updateQuota(root, "codex", models, [], { ...change, agent: "oliver-developer" })).toThrow();
  const pins = new Map([["planner", first.id]]);
  expect(() => updateQuota(root, "codex", models, [], { ...change, pins })).toThrow();
  expect(readFileSync(file, "utf8")).toBe(waiting);
  updateQuota(root, "codex", models, [], { ...change, pins, confirmed: first.id });
  expect(recovery(root, "codex", models, [], { pins })).toEqual({ action: "resume", model: first.id, excluded: [] });
});

test("an interrupted temporary write does not block a later quota update", () => {
  assigned();
  const orphan = file + ".tmp";
  writeFileSync(orphan, "interrupted write");
  updateQuota(root, "codex", models, [], { agent, current: first.id });
  expect(readFileSync(orphan, "utf8")).toBe("interrupted write");
  expect(recovery(root, "codex", models).action).toBe("reassign");
});
