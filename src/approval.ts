import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { roles } from "./agents";
import type { Cli } from "./files";
import { bindings } from "./inventory";
import { checkpoint, decide } from "./progress";
import { needsApproval, type Model } from "./routing";

type Saved = NonNullable<ReturnType<typeof checkpoint>>;

function record(home: string, root: string, saved: Saved) {
  const { task_id, cli } = saved.state;
  if (typeof task_id !== "string" || !/^[\w][\w.-]{0,127}$/.test(task_id)) {
    throw new Error("Defina um task_id único no cabeçalho da tarefa ativa.");
  }
  const dir = join(home, ".oliver");
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (info && !info.isDirectory()) throw new Error("Diretório de aprovação inválido.");
  const project = realpathSync(root);
  if (project === realpathSync(home)) throw new Error("Use um diretório de projeto separado.");
  const digest = (text: string) => createHash("sha256").update(text).digest("hex");
  return {
    dir, file: join(dir, `approval-${digest(JSON.stringify([project, cli]))}`),
    value: digest(JSON.stringify([project, saved.text])),
  };
}

export function approved(home: string, root: string, saved: Saved) {
  try {
    const { file, value } = record(home, root, saved);
    const info = lstatSync(file);
    return info.isFile() && info.size === value.length && readFileSync(file, "utf8") === value;
  } catch {
    return false;
  }
}

export function requestApproval(root: string, cli: Cli, home: string, models: Model[], excluded: string[]) {
  const saved = checkpoint(root);
  const agent = saved?.state.agent;
  if (!saved || typeof agent !== "string" || !agent.startsWith("oliver-") || agent === "oliver-oliver"
    || !Object.hasOwn(roles, agent.slice(7))) throw new Error("Especialista inválido.");
  const current = decide(saved.state, cli, models, excluded, { home, agent, pins: bindings(cli, home) });
  const model = models.find(item => item.id === current.model);
  if (current.action !== "resume" || saved.state.tier !== "strong" || !model || !needsApproval(model, "strong")) {
    throw new Error("A aprovação exige uma tarefa complexa ativa com modelo leve disponível.");
  }
  const { dir, file, value } = record(home, root, saved);
  return {
    warning: `Tarefa ${saved.state.task_id} (${cli}, ${agent}). O modelo leve ${model.id} pode cometer mais erros ou deixar requisitos de fora nesta tarefa complexa. Revise o resultado.`,
    confirm() {
      if (checkpoint(root)?.text !== saved.text) throw new Error("A tarefa mudou. Revise antes de aprovar.");
      mkdirSync(dir, { recursive: true });
      const temp = file + "." + randomUUID();
      writeFileSync(temp, value, { flag: "wx", mode: 0o600 });
      try {
        renameSync(temp, file);
      } catch (error) {
        unlinkSync(temp);
        throw error;
      }
    },
  };
}
