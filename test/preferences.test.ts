import { expect, test } from "bun:test";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { agents } from "../src/setup";
import { preferences } from "../src/preferences";
import { write } from "../src/files";

test("legacy selections no longer limit profiles and other preferences remain validated", () => {
  const home = mkdtempSync(join(tmpdir(), "oliver prefs "));
  try {
    const file = join(home, ".oliver", "codex", "config.json");
    write(file, JSON.stringify({agents:["planner","tester"], frontendSkill:"product-design"}));
    const profiles = agents("codex", home);
    expect(profiles.size).toBe(11);
    expect([...profiles.values()].join(" ")).toContain("oliver-architect");
    expect(agents("claude", home).size).toBe(11);
    for (const bad of [{unknown:true}, {git:"push"},
      {context7:1}, {frontendSkill:"../bad"}, {permissions:"never"}]) {
      write(file, JSON.stringify(bad));
      expect(() => preferences("codex", home)).toThrow();
    }
  } finally {
    rmSync(home, {recursive:true, force:true});
  }
});
