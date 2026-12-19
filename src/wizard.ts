import { preferences } from "./preferences";

const labels: Record<string, string> = {
  ponytail: "Ponytail para simplificar o código", playwright: "Playwright para testar páginas",
  context7: "Context7 para consultar documentação",
};

type Ask = (prompt: string) => Promise<string>;

async function choose(ask: Ask, prompt: string, accepts: (s: string) => boolean) {
  for (;;) {
    const answer = (await ask(prompt)).trim();
    if (accepts(answer)) return answer;
    prompt = "Opção inválida. " + prompt.replace(/^Opção inválida\. /, "");
  }
}

export async function yes(ask: Ask, prompt: string, initial = false) {
  const answer = await choose(ask, prompt + (initial ? " [S/n] " : " [s/N] "), s => /^[sn]?$/i.test(s));
  return answer ? answer.toLowerCase() === "s" : initial;
}

async function select(ask: Ask, title: string, names: string[], current: string[]) {
  const list = names.map((name, i) => (i+1) + "  " + (labels[name] ?? name)).join("\n");
  const preset = names.flatMap((name, i) => current.includes(name) ? [i+1] : []).join(",") || "0";
  const input = await choose(ask, title + "\n" + list + "\nNúmeros separados por vírgula, * todos, 0 nenhum [" + preset + "] ",
    s => ["", "0", "*"].includes(s) || s.split(",").every(n => /^\d+$/.test(n.trim()) && +n > 0 && +n <= names.length));
  const values = (input || preset).split(",").map(Number);
  return names.filter((_, i) => input === "*" || values.includes(i+1));
}

export async function wizard(home: string, ask: Ask) {
  const target = await choose(ask, "Oliver  |  1 Codex   2 OpenCode   3 Claude Code   0 Sair\nEscolha a CLI: ", s => /^[0-3]$/.test(s));
  if (target === "0") return;
  const cli = (["codex","opencode","claude"] as const)[Number(target)-1];
  const prefs = preferences(cli, home);
  const items = ["ponytail", "playwright", "context7"] as const;
  const extras = await select(ask, "Integrações opcionais (Playwright baixa o Chromium)", [...items], items.filter(k => prefs[k]));
  for (const key of items) prefs[key] = extras.includes(key);
  const skill = await choose(ask, "Skill de interface adicional já instalada, - para remover [" + (prefs.frontendSkill || "nenhuma") + "] ",
    s => !s || s === "-" || /^[a-z0-9][a-z0-9-]{0,63}$/.test(s));
  prefs.frontendSkill = skill === "-" ? "" : skill || prefs.frontendSkill;
  prefs.permissions = await yes(ask, "Pedir confirmação também para ações de rotina?", prefs.permissions === "ask") ? "ask" : "routine";
  if (prefs.git !== "off") prefs.git = await yes(ask, "Pedir confirmação antes de cada commit local?", prefs.git === "ask") ? "ask" : "local";
  const summary = "Instalar em " + cli + " para todos os projetos deste usuário?\n" +
    "O Oliver será o agente padrão e instalará todos os especialistas.\n" +
    "Integrações opcionais: " + (extras.join(", ") || "nenhum") + ".\n" +
    "Baixar requisitos e aplicar essas escolhas?";
  if (!await yes(ask, summary, true)) return;
  const login = prefs.context7 && cli !== "claude" && await yes(ask, "Iniciar o acesso ao Context7 com sua conta nesta CLI?");
  return { cli, prefs, login };
}
