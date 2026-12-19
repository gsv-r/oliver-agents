import type { Model } from "./routing";

export const providers = {
  codex: { domain: "api.openai.com", key: "OPENAI_API_KEY" },
  claude: { domain: "api.anthropic.com", key: "ANTHROPIC_API_KEY" },
};

// A provider catalog may include IDs the CLI cannot use. Never add them to automatic routing.
export async function catalog(cli: keyof typeof providers, key: string,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch): Promise<Model[]> {
  const url = new URL("https://" + providers[cli].domain + "/v1/models");
  const headers: Record<string, string> = { Authorization: "Bearer " + key };
  if (cli === "claude") headers["anthropic-version"] = "2026-10-21";
  const ids = new Set<string>();
  const cursors = new Set<string>();
  const signal = AbortSignal.timeout(15000);
  for (;;) {
    const response = await request(url.href, {headers, signal, redirect:"error"});
    if (!response.ok) throw new Error("Catálogo indisponível (HTTP " + response.status + ").");
    const page = await response.json().catch(() => null);
    if (!Array.isArray(page?.data)) throw new Error("Catálogo inválido.");
    for (const item of page.data) {
      if (typeof item?.id === "string" && /^[^\s\x00-\x1f\x7f-\x9f]+$/.test(item.id)) ids.add(item.id);
    }
    if (cli !== "claude" || !page.has_more) break;
    const cursor = page.last_id;
    if (typeof cursor !== "string" || !cursor || cursors.has(cursor)) throw new Error("Paginação inválida.");
    cursors.add(cursor);
    url.searchParams.set("after_id", cursor);
  }
  return [...ids].map(id => ({id}));
}
