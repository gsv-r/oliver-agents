import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("nested npx installers ignore the outer relative package and keep the npm cache", async () => {
  const home = mkdtempSync(join(tmpdir(), "oliver-npx-"));
  try {
    const build = await Bun.build({ entrypoints: ["src/oliver.ts"], target: "node" });
    expect(build.success).toBeTrue();
    const bundle = join(home, "oliver.mjs");
    writeFileSync(bundle, await build.outputs[0].text());
    const preload = join(home, "probe.cjs");
    writeFileSync(preload, `
      require("node:child_process").spawnSync = (command, args, options) => {
        if (command === "npx" || args.includes("npx.cmd")) {
          const env = options.env ?? process.env;
          console.log(JSON.stringify([env.npm_config_package, env.npm_config_cache]));
        }
        return { status: 0 };
      };
      require("node:module").syncBuiltinESMExports();
    `);
    const result = Bun.spawnSync(["node", "--require", preload, bundle, "install", "codex"], {
      env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"),
        npm_config_package: "./oliver-agents-0.1.0.tgz", npm_config_cache: "fixture-cache" },
    });
    // Six skills and Context7. The stub does not install files, so the final gate must fail.
    expect(result.stdout.toString().trim().split(/\r?\n/)).toEqual(Array(7).fill('[null,"fixture-cache"]'));
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("context7 MCP");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
