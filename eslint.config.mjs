import stylistic from "@stylistic/eslint-plugin";
import tseslint from "typescript-eslint";

// Layout rules only. They keep the code spread over several lines: one
// statement per line, braces on every block, and no object, call or
// parameter list squeezed onto a single long line. Prettier does the actual
// wrapping; these rules reject condensed code that Prettier would leave alone.
export default [
  {
    ignores: ["**/node_modules/**", "**/dist/**", "mintlify/**", "site/**"],
  },
  {
    files: ["**/*.{ts,tsx,mjs,js}"],
    languageOptions: {
      parser: tseslint.parser,
    },
    plugins: {
      "@stylistic": stylistic,
    },
    rules: {
      curly: ["error", "all"],
      "max-statements-per-line": ["error", { max: 1 }],
      "@stylistic/brace-style": ["error", "1tbs", { allowSingleLine: false }],
      "@stylistic/object-curly-newline": [
        "error",
        { ObjectExpression: { multiline: true, minProperties: 4 } },
      ],
    },
  },
];
