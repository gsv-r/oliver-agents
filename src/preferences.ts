import { join } from "node:path";
import { json, type Cli } from "./files";

export type Preferences = {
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
    ponytail: false, playwright: false, frontendSkill: "", context7: true,
    permissions: "routine", git: "local", remote: "ask",
  };
  // Older installations could select a subset. Drop that choice on the next successful install.
  const { agents: _legacySelection, ...saved } = json(file);
  const prefs = { ...defaults, ...saved };
  const { frontendSkill } = prefs;
  if (Object.keys(prefs).some(k => !Object.hasOwn(defaults, k))
    || typeof frontendSkill !== "string" || (frontendSkill && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(frontendSkill))
    || [prefs.context7, prefs.ponytail, prefs.playwright].some(v => typeof v !== "boolean")
    || !["routine", "ask"].includes(prefs.permissions) || !["ask", "never"].includes(prefs.remote)
    || !["local", "ask", "off"].includes(prefs.git)) {
    throw new Error("Invalid Oliver preferences in " + file);
  }
  return prefs;
}
