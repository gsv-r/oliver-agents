import { join } from "node:path";
import { roles } from "./agents";
import { json, type Cli } from "./files";

export type Preferences = {
  agents: string[];
  ponytail: boolean;
  playwright: boolean;
  frontendSkill: string;
  context7: boolean;
  permissions: "routine" | "ask";
  git: "local" | "ask" | "off";
  remote: "ask" | "never";
};

export function configFile(cli: Cli, home: string) {
  return join(home, ".oliver", cli, "config.json");
}

export function preferences(cli: Cli, home: string): Preferences {
  const file = configFile(cli, home);
  const defaults: Preferences = {
    agents: Object.keys(roles).filter(name => name !== "oliver"),
    ponytail: false, playwright: false, frontendSkill: "", context7: true,
    permissions: "routine", git: "local", remote: "ask",
  };
  const prefs = { ...defaults, ...json(file) };
  const { agents, frontendSkill } = prefs;
  if (Object.keys(prefs).some(k => !Object.hasOwn(defaults, k))
    || !Array.isArray(agents) || !agents.includes("planner") || new Set(agents).size !== agents.length
    || agents.some(name => !defaults.agents.includes(name))
    || typeof frontendSkill !== "string" || (frontendSkill && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(frontendSkill))
    || [prefs.context7, prefs.ponytail, prefs.playwright].some(v => typeof v !== "boolean")
    || !["routine", "ask"].includes(prefs.permissions) || !["ask", "never"].includes(prefs.remote)
    || !["local", "ask", "off"].includes(prefs.git)) {
    throw new Error("Invalid Oliver preferences in " + file);
  }
  return prefs;
}
