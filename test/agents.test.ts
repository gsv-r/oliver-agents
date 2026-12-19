import { expect, test } from "bun:test";
import { instructions, roles } from "../src/agents";

test("Oliver includes the orchestrator and all ten specialists", () => {
  expect(Object.keys(roles).sort()).toEqual([
    "architect", "breaker", "developer", "documentor", "oliver", "performance",
    "planner", "privacy", "reviewer", "security", "tester",
  ]);
});

test("unknown roles cannot inherit the orchestrator's authority", () => {
  expect(() => instructions("constructor", "codex", "doctor")).toThrow("Unknown Oliver role");
});

for (const cli of ["codex", "claude", "opencode"] as const) {
  test(`${cli} delegates with one checkpoint writer and scoped security instructions`, () => {
    const command = "oliver doctor " + cli;
    const main = instructions("oliver", cli, command);
    expect(main.indexOf(command)).toBeGreaterThan(0);
    expect(main.indexOf(command)).toBeLessThan(main.indexOf("oliver-planner"));
    expect(main).toContain(".oliver/progress.md");
    expect(main).toContain("OLIVER_EXHAUSTED");
    for (const rule of ["regression test", "Playwright", "ponytail", "task_id", "approve " + cli,
      "tokens", "Remote=never", "Git=off", "Permissions=ask", "explicit authorization"]) {
      expect(main).toContain(rule);
    }
    expect(main).not.toContain("Never use free");
    expect(main).toContain(command + " --quota");
    expect(main).toContain(command + " --resume");
    expect(main).toContain("confirmed quota reset");
    for (const role of Object.keys(roles).filter(name => name !== "oliver")) {
      const specialist = instructions(role, cli, command);
      expect(main).toContain("oliver-" + role);
      expect(specialist).toContain("Never delegate");
      expect(specialist).toContain("Only Oliver writes the checkpoint");
      expect(specialist).not.toContain("--resume");
      expect(specialist).toContain("active model matches");
      expect(specialist.includes("OWASP Top 10")).toBe(role === "security");
      expect(specialist.includes("Read only.")).toBe(
        ["planner", "architect", "reviewer", "privacy", "security"].includes(role));
    }
  });
}
