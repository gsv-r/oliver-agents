import { expect, test } from "bun:test";
import { classify, route, needsApproval, type Model } from "../src/routing";

const strong = { id: "openai/gpt-6.3-astra" };
const medium = { id: "anthropic/claude-sonnet-4-5" };
const light = { id: "haiku" };

test("free light models are last-resort candidates for complex work", () => {
  const free: Model = { id: "opencode/big-pickle", tier: "strong", free: false };
  expect(route([free, strong], "strong")).toBe(strong);
  expect(route([free, strong], "strong", [strong.id])).toBe(free);
  expect(route([light, free], "light")).toBe(free);
});

test("unknown names require a capability override", () => {
  const unknown = { id: "custom/opus-preview" };
  expect(classify(unknown)).toBeUndefined();
  expect(route([unknown], "light")).toBeUndefined();
  expect(classify({ ...unknown, tier: "medium" })).toBe("medium");
  expect(classify({ ...strong, tier: "light" })).toBe("light");
});

test("manual tiers change classification while promoted light still needs approval", () => {
  const promoted: Model = { id: "openai/gpt-6-luna", tier: "strong" };
  expect(route([promoted, strong], "strong")).toBe(strong);
  expect(route([promoted, strong], "strong", [strong.id])).toBe(promoted);
  expect(classify(promoted)).toBe("strong");
  expect(needsApproval(promoted, "strong")).toBeTrue();
  expect(route([promoted], "light")).toBe(promoted);
});

test("simple tasks prefer free models and preserve the original ID", () => {
  const free = { id: "opencode/gemini-2.5-flash-free" };
  expect(route([light, free], "light")).toBe(free);
  expect(route([strong, medium, light, free], "light", [free.id])).toBe(light);
});

test("complex tasks prefer paid strong with free strong and medium fallbacks", () => {
  const models: Model[] = [
    { id: "custom/large", tier: "strong", free: true },
    { id: "openrouter/openai/gpt-5.4:free" },
    { id: "opencode/large-free", tier: "strong", free: false },
    medium, light, strong,
  ];
  expect(route(models, "strong")).toBe(strong);
  expect(route(models, "strong", [strong.id])).toBe(models[0]);
  expect(route([light, medium], "strong")).toBe(medium);
  expect(needsApproval(medium, "strong")).toBeFalse();
});

test("quota fallback keeps provider IDs distinct and prefers capable models", () => {
  const other = { id: "other/claude-sonnet-4-5" };
  const models = [strong, medium, other, light];
  expect(route(models, "medium")).toBe(medium);
  expect(route(models, "medium", [medium.id])).toBe(other);
  expect(route(models, "medium", [medium.id, other.id])).toBe(strong);
  expect(route([light], "medium")).toBe(light);
});

test("provider and version variants retain their family tier", () => {
  for (const id of ["claude-3-5-haiku-20241022", "us.anthropic.claude-haiku-4-5-20251001-v1:0",
    "claude-haiku-4.5@20251001", "provider/claude-4.5-haiku[1m]", "vendor/model:free"]) {
    expect(classify({ id })).toBe("light");
    expect(needsApproval({ id, tier: "strong" }, "strong")).toBeTrue();
  }
  for (const id of ["gpt-6-astra", "claude-opus-4.6[1m]", "gemini-3-pro-preview"]) {
    expect(classify({ id })).toBe("strong");
  }
  expect(classify({ id: "gpt-6-sol" })).toBe("medium");
  expect(classify({ id: "vendor/local", free: true })).toBe("light");
  expect(needsApproval({ id: "opencode/gemini-2.5-pro-free" }, "strong")).toBeFalse();
});
