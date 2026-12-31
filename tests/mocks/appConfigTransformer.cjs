/* eslint-disable @typescript-eslint/no-require-imports -- Jest loads transformers as CommonJS */
const ts = require("typescript");

module.exports = {
  process(source, filename) {
    const transformed = source.replace("import.meta.env", "globalThis.__APP_CONFIG_ENV__ || {}");
    const { outputText } = ts.transpileModule(transformed, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        verbatimModuleSyntax: false,
      },
    });
    return { code: outputText };
  },
};
