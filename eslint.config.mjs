import stylistic from "@stylistic/eslint-plugin";
import tseslint from "typescript-eslint";

// Layout rules only. They keep the code spread over several lines: one
// statement per line and braces on every block. Prettier does the wrapping;
// these rules reject condensed code that Prettier would leave alone.
export default [
  { ignores: ["**/node_modules/**", "**/dist/**", "mintlify/**", "site/**"] },
  {
    files: ["**/*.{ts,tsx,mjs,js}"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "@stylistic": stylistic },
    rules: {
      curly: ["error", "all"],
      "max-statements-per-line": ["error", { max: 1 }],
      "@stylistic/brace-style": ["error", "1tbs", { allowSingleLine: false }],
    },
  },
];
