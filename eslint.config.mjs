import js from "@eslint/js";

const readonly = (names) =>
  Object.fromEntries(names.map((name) => [name, "readonly"]));

const nodeGlobals = readonly([
  "process",
  "console",
  "Buffer",
  "URL",
  "setTimeout",
  "clearTimeout",
  "fetch",
  "Response",
  "AbortSignal",
  "AbortController",
]);

export default [
  { ignores: ["node_modules/"] },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: nodeGlobals,
    },
  },
  {
    files: ["skills/web-asset/assets/*.js"],
    languageOptions: { globals: readonly(["window", "document"]) },
  },
];
