import { expect, test } from "bun:test";
import { classify } from "../src/routing";

test("Fable and common provider families have explicit tiers", () => {
  expect(classify({id:"anthropic/claude-fable-5-2"})).toBe("strong");
  expect(classify({id:"openai/gpt-5.3-codex"})).toBe("strong");
  expect(classify({id:"deepseek/deepseek-reasoner"})).toBe("strong");
});

test("read-only provider catalog follows cursors and rejects repeated pages", async () => {
  const { catalog } = await import("../src/catalog");
  const pages: string[] = [];
  const result = await catalog("claude", "test", async (url, init) => {
    expect(init.redirect).toBe("error");
    pages.push(url);
    return Response.json({data:[{id:"model-" + pages.length}], last_id:"model-1", has_more:pages.length === 1});
  });
  expect(result).toEqual([{id:"model-1"},{id:"model-2"}]);
  expect(pages[1]).toContain("after_id=model-1");
  await expect(catalog("claude","test",async () =>
    Response.json({data:[], has_more:true, last_id:"same"}))).rejects.toThrow();
  await expect(catalog("codex","test",async () =>
    new Response("private", {status:403}))).rejects.toThrow("403");
});
