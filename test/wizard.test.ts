import { expect, test } from "bun:test";
import { wizard } from "../src/wizard";
import { tmpdir } from "node:os";
import { join } from "node:path";

function answers(...lines: string[]) {
  return wizard(join(tmpdir(), "oliver-absent-home"), async () => {
    if (!lines.length) throw new Error("Unexpected prompt");
    return lines.shift()!;
  });
}

test("guided install retries invalid answers and configures a single CLI", async () => {
  const choice = await answers("4", "2", "x", "1,3", "1,2", "my-ui", "s", "n", "s");
  expect(choice?.cli).toBe("opencode");
  expect(choice?.prefs).toMatchObject({agents:["planner","architect","breaker"], context7:false,
    ponytail:true, playwright:true, frontendSkill:"my-ui", permissions:"ask", git:"local"});
  expect(choice?.login).toBeFalse();
});

test("Enter keeps defaults and login requires a separate affirmative answer", async () => {
  for (const [n, cli] of (["codex","opencode","claude"] as const).entries()) {
    const choice = await answers(String(n+1), "", "", "", "", "", "s", "");
    expect(choice?.cli).toBe(cli);
    expect(choice?.prefs.agents.length).toBe(10);
    expect(choice?.login).toBeFalse();
  }
});

test("specialists are described in Portuguese and the menu explains optional tools", async () => {
  const prompts: string[] = [];
  const lines = ["1", "", "", "", "", "", "s", "s"];
  const result = await wizard(join(tmpdir(), "oliver-absent-home"), async text => {
    prompts.push(text);
    return lines.shift()!;
  });
  expect(result?.login).toBeTrue();
  expect(prompts[1]).toContain("Desenvolvimento");
  expect(prompts[2]).toContain("documentação");
});

test("cancelling before provisioning returns no selection", async () => {
  expect(await answers("0")).toBeUndefined();
  expect(await answers("3", "", "", "", "", "", "n")).toBeUndefined();
});
