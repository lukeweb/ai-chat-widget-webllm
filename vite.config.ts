import { fileURLToPath, URL } from 'node:url'

import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

// Relative path with the extension: the bundle of this config has no "@" alias.
import { checkSettings } from './src/config/checkSettings.ts'

// Stops the build and the development server when a setting is invalid, with the rules of the page.
// It reads config.env: the values Vite resolved from the .env files for the mode and the process
// environment, which are the values the build embeds. `vite preview` serves files that are already built.
const settingsCheck = (): Plugin => ({
  name: 'check-settings',
  apply: (_config, env) => !env.isPreview,
  configResolved(config) {
    const { errors, unknown } = checkSettings(config.env)
    // Names only: the value of an unknown name may be private.
    for (const name of unknown) {
      config.logger.warn(
        `${name} is not a setting of this widget. Its value is still included in the public bundle.`,
      )
    }
    if (errors.length > 0) {
      throw new Error(
        [
          `Invalid settings for mode "${config.mode}" (from .env files or the environment):`,
          ...errors.map((message) => `  - ${message}`),
        ].join('\n'),
      )
    }
  },
})

// https://vite.dev/config/
export default defineConfig({
  // Relative base: the addresses of chunks and of the worker are resolved against the script that
  // refers to them, not against the host page, so they stay on the origin that serves the widget.
  // Browsers refuse to start a worker from another origin; src/services/engineWorker.ts handles that.
  base: './',
  build: {
    rolldownOptions: {
      output: {
        // A stable address for host pages. Chunks and the worker keep their hashed names in assets/.
        entryFileNames: 'widget.js',
      },
    },
  },
  // Module workers, as on the development server: relative addresses in the worker are then resolved
  // from its real file, also when it is imported by a blob.
  worker: {
    format: 'es',
  },
  plugins: [
    settingsCheck(),
    vue({
      customElement: true
    }),
    vueDevTools(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
