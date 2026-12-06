// Only the rules that find mistakes (a promise nobody waits for, an unused name); style is not linted.
import tseslint from "typescript-eslint";

export default tseslint.config(
    {ignores: ["lib/**", "docs-site/**", "demo/dist/**", "node_modules/**", "spikes/**", "coverage/**"]},
    {
        files: ["src/**/*.ts", "test/**/*.ts"],
        languageOptions: {parser: tseslint.parser, parserOptions: {project: ["./tsconfig.json", "./test/tsconfig.json"], tsconfigRootDir: import.meta.dirname}},
        plugins: {"@typescript-eslint": tseslint.plugin},
        rules: {
            "@typescript-eslint/no-floating-promises": "error",
            "@typescript-eslint/no-misused-promises": "error",
            "@typescript-eslint/await-thenable": "error",
            "@typescript-eslint/no-unused-vars": ["error", {argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none"}],
        },
    },
);
