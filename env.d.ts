/// <reference types="vite/client" />

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent;
  export default component;
}

declare module "*.ce.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent;
  export default component;
}

// The names come from SETTING_NAMES, so they are declared once.
type SettingsEnv = import("./src/config/createAppConfig.ts").RawAppEnv;

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface ImportMetaEnv extends SettingsEnv {}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
