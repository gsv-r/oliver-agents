const rank = { light: 0, medium: 1, strong: 2 };
type Tier = keyof typeof rank;

export type Model = { id: string; tier?: Tier; free?: boolean };

const freeSuffix = /[-:]free$/i;
const freeOpenCode = /^opencode\/(?:big-pickle|.+-free)$/i;
const known = new Map<string, Tier>([
  ["gpt-5.4", "strong"],
  ["opus", "strong"],
  ["fable", "strong"],
  ["deepseek-reasoner", "strong"],
  ["deepseek-chat", "medium"],
  ["mistral-large-latest", "strong"],
  ["mistral-small-latest", "light"],
  ["claude-opus-4-6", "strong"],
  ["gemini-2.5-pro", "strong"],
  ["gpt-5.4-mini", "medium"],
  ["sonnet", "medium"],
  ["claude-sonnet-4-5", "medium"],
  ["claude-sonnet-4-6", "medium"],
  ["gemini-2.5-flash", "medium"],
  ["gpt-5.4-nano", "light"],
  ["haiku", "light"],
  ["claude-haiku-4-5", "light"],
  ["gemini-2.5-flash-lite", "light"],
]);

const gptTiers = new Map<string, Tier>([
  ["astra", "strong"], ["sol", "medium"], ["terra", "medium"],
  ["luna", "light"], ["mini", "medium"], ["nano", "light"],
]);

function nativeTier(model: Model): Tier | undefined {
  const name = model.id.split("/").pop()!.toLowerCase().replace(freeSuffix, "")
    .replace(/\[(?:1m|200k)\]$/, "").replace(/(?:@\d{8}|-v\d+:\d+)$/, "");
  const direct = known.get(name);
  if (direct) return direct;
  const claude = /^(?:[\w.-]*anthropic\.)?claude-(?:(\d+(?:[.-]\d{1,2})?)-)?(opus|sonnet|haiku|fable)(?:-\d+(?:[.-]\d{1,2})?)?(?:-\d{8})?(?:-latest)?$/.exec(name);
  if (claude) return known.get(claude[2]);
  if (/^gpt-[56](?:\.\d+)?(?:-codex|-pro)?(?:-\d{4}-\d{2}-\d{2})?$/.test(name)) return "strong";
  const gpt = /^gpt-\d+(?:\.\d+)?-(astra|sol|terra|luna|mini|nano)(?:-\d{4}-\d{2}-\d{2})?$/.exec(name);
  if (gpt) return gptTiers.get(gpt[1]);
  const gemini = /^gemini-\d+(?:\.\d+)?-(pro|flash|flash-lite)(?:-preview|-latest|-\d+)?$/.exec(name);
  if (gemini) return gemini[1] === "pro" ? "strong" : gemini[1] === "flash" ? "medium" : "light";
  if (freeOpenCode.test(model.id) || freeSuffix.test(model.id) || (model.free && !model.tier)) return "light";
}

export function classify(model: Model): Tier | undefined {
  return model.tier ?? nativeTier(model);
}

export function needsApproval(model: Model, tier: Tier) {
  return tier === "strong" && (classify(model) === "light" || nativeTier(model) === "light");
}

export function route(models: Model[], complexity: Tier, exhausted: string[] = []): Model | undefined {
  const unavailable = new Set(exhausted);
  let best: Model | undefined;
  let bestScore = Infinity;
  for (const model of models) {
    if (!model.id.trim() || unavailable.has(model.id)) continue;
    const tier = classify(model);
    if (!tier) continue;
    const free = model.free || freeSuffix.test(model.id) || freeOpenCode.test(model.id);
    // Prefer the requested tier, then higher capability, then the closest fallback.
    const delta = rank[tier] - rank[complexity];
    const fit = delta >= 0 ? delta : 2 - delta;
    const score = complexity === "light" ? fit - (free ? 3 : 0)
      : (needsApproval(model, complexity) ? 10 : 0) + fit * 2 + (free ? 1 : 0);
    if (score < bestScore) {
      best = model;
      bestScore = score;
    }
  }
  return best;
}
