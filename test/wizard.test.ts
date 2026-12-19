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
  const choice = await answers("4", "2", "x", "1,2", "my-ui", "s", "n", "s");
  expect(choice?.cli).toBe("opencode");
  expect(choice?.prefs).toMatchObject({context7:false,
    ponytail:true, playwright:true, frontendSkill:"my-ui", permissions:"ask", git:"local"});
  expect(choice?.login).toBeFalse();
});

test("Enter keeps defaults and login requires a separate affirmative answer", async () => {
  for (const [n, cli] of (["codex","opencode","claude"] as const).entries()) {
    const choice = await answers(String(n+1), "", "", "", "", "s", "");
    expect(choice?.cli).toBe(cli);
    expect(choice?.prefs).not.toHaveProperty("agents");
    expect(choice?.login).toBeFalse();
  }
});

test("the menu goes straight from CLI to integrations and includes every specialist", async () => {
  const prompts: string[] = [];
  const lines = ["1", "", "", "", "", "s", "s"];
  const result = await wizard(join(tmpdir(), "oliver-absent-home"), async text => {
    prompts.push(text);
    return lines.shift()!;
  });
  expect(prompts[1]).toContain("Integrações opcionais");
  expect(prompts.join(" ")).toContain("todos os especialistas");
  expect(result?.login).toBeTrue();
});

test("cancelling before provisioning returns no selection", async () => {
  expect(await answers("0")).toBeUndefined();
  expect(await answers("3", "", "", "", "", "n")).toBeUndefined();
});
