const rank = { light: 0, medium: 1, strong: 2 };
type Tier = keyof typeof rank;

export type Model = { id: string; tier?: Tier; free?: boolean };

const freeSuffix = /[-:]free$/i;
const freeOpenCode = /^opencode\/(?:big-pickle|.+-free)$/i;
const known = new Map<string, Tier>([
  ["gpt-6.3-astra", "strong"],
  ["gpt-6.2-astra", "strong"],
  ["gpt-6.2-sol", "medium"],
  ["gpt-6.1-sol", "medium"],
  ["gpt-6-luna", "light"],
  ["gpt-5.6-luna", "light"],
  ["gpt-5.4", "strong"],
  ["opus", "strong"],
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

export function classify(model: Model): Tier | undefined {
  if (freeOpenCode.test(model.id)) return "light";
  const name = model.id.split("/").pop()!.toLowerCase().replace(freeSuffix, "");
  const family = /^claude-(opus|sonnet|haiku)-\d+(?:-\d{1,2})?(?:-\d{8})?$/.exec(name);
  const capability = known.get(family?.[1] ?? name);
  if (!capability) return model.tier;
  return model.tier && rank[model.tier] < rank[capability] ? model.tier : capability;
}

export function route(models: Model[], complexity: Tier, exhausted: string[] = []): Model | undefined {
  const unavailable = new Set(exhausted);
  let best: Model | undefined;
  let bestScore = Infinity;
  for (const model of models) {
    if (!model.id.trim() || unavailable.has(model.id)) continue;
    const tier = classify(model);
    if (!tier || rank[tier] < rank[complexity]) continue;
    const free = model.free || freeSuffix.test(model.id) || freeOpenCode.test(model.id);
    if (complexity === "strong" && free) continue;

    // For simple tasks, all capable free models precede paid ones.
    const score = complexity === "light" && free ? rank[tier] - 3 : rank[tier];
    if (score < bestScore) {
      best = model;
      bestScore = score;
    }
  }
  return best;
}
