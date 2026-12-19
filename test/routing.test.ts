import { expect, test } from "bun:test";
import { classify, route, type Model } from "../src/routing";

const strong = { id: "openai/gpt-6.3-astra" };
const medium = { id: "anthropic/claude-sonnet-4-5" };
const light = { id: "haiku" };

test("an inventory override cannot promote a free OpenCode model to complex work", () => {
  const free: Model = { id: "opencode/big-pickle", tier: "strong", free: false };
  expect(route([free, strong], "strong")).toBe(strong);
  expect(route([free, strong], "strong", [strong.id])).toBeUndefined();
  expect(route([light, free], "light")).toBe(free);
});

test("unknown names require a capability override", () => {
  const unknown = { id: "custom/opus-preview" };
  expect(classify(unknown)).toBeUndefined();
  expect(route([unknown], "light")).toBeUndefined();
  expect(classify({ ...unknown, tier: "medium" })).toBe("medium");
  expect(classify({ ...strong, tier: "light" })).toBe("light");
});

test("manual tiers cannot upgrade a known light model for complex work", () => {
  const promoted: Model = { id: "openai/gpt-6-luna", tier: "strong" };
  expect(route([promoted, strong], "strong")).toBe(strong);
  expect(route([promoted, strong], "strong", [strong.id])).toBeUndefined();
  expect(route([promoted], "light")).toBe(promoted);
});

test("simple tasks prefer free models and preserve the original ID", () => {
  const free = { id: "opencode/gemini-2.5-flash-free" };
  expect(route([light, free], "light")).toBe(free);
  expect(route([strong, medium, light, free], "light", [free.id])).toBe(light);
});

test("complex tasks never use free or lower tier models", () => {
  const models: Model[] = [
    { id: "custom/large", tier: "strong", free: true },
    { id: "openrouter/openai/gpt-5.4:free" },
    { id: "opencode/large-free", tier: "strong", free: false },
    medium, light, strong,
  ];
  expect(route(models, "strong")).toBe(strong);
  expect(route(models, "strong", [strong.id])).toBeUndefined();
});

test("quota fallback keeps provider IDs distinct and respects minimum capability", () => {
  const other = { id: "other/claude-sonnet-4-5" };
  const models = [strong, medium, other, light];
  expect(route(models, "medium")).toBe(medium);
  expect(route(models, "medium", [medium.id])).toBe(other);
  expect(route(models, "medium", [medium.id, other.id])).toBe(strong);
  expect(route([light], "medium")).toBeUndefined();
});
