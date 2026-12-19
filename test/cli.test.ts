import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { write } from "../src/files";

test("models lists all IDs without installing and flags heavy assignments", () => {
  const home = mkdtempSync(join(tmpdir(), "oliver models "));
  try {
    write(join(home, ".oliver/models.json"), JSON.stringify({codex:[
      {id:"custom/small", tier:"light", roles:["planner"]}, {id:"custom/unmapped"},
      {id:"gpt-6-luna", tier:"strong"},
    ]}));
    const result = Bun.spawnSync([process.execPath,"src/oliver.ts","models","codex"], {
      env:{...process.env, HOME:home, USERPROFILE:home, CODEX_HOME:join(home,".codex")},
    });
    expect(result.exitCode).toBe(0);
    const output = result.stdout.toString();
    for (const id of ["custom/small","custom/unmapped","gpt-6-luna"]) expect(output).toContain(id);
    expect(output).toContain("autorização");
  } finally {
    rmSync(home, {recursive:true, force:true});
  }
});

test("token comparison reports host counts and handles zero baseline", () => {
  const result = Bun.spawnSync([process.execPath,"src/oliver.ts","tokens","30","20","100"]);
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toContain("50 tokens");
  expect(result.stdout.toString()).toContain("50%");
  expect(Bun.spawnSync([process.execPath,"src/oliver.ts","tokens","30","20","0"]).exitCode).toBe(1);
});
