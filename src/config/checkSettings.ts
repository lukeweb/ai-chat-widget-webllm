// Relative imports with the .ts extension: vite.config.ts imports this file, and the bundle of the
// Vite config has no "@" alias.
import { createAppConfig, SETTING_NAMES, type RawAppEnv } from "./createAppConfig.ts";

export interface SettingsCheck {
  errors: string[];
  unknown: string[];
}

const hasOwn = (env: object, name: string): boolean =>
  Object.prototype.hasOwnProperty.call(env, name);

// Checks each setting on its own with the page's function, so one run reports every invalid value.
// `unknown` holds names only: the value of an unknown name may be private.
export const checkSettings = (env: Readonly<Record<string, string | undefined>>): SettingsCheck => {
  const errors: string[] = [];

  for (const name of SETTING_NAMES) {
    if (!hasOwn(env, name)) continue;
    const single: RawAppEnv = { [name]: env[name] };
    try {
      createAppConfig(single);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  const known: readonly string[] = SETTING_NAMES;
  const unknown = Object.keys(env).filter((name) => name.startsWith("VITE_") && !known.includes(name));

  return { errors, unknown };
};
