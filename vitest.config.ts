import {defineConfig} from "vitest/config";

export default defineConfig({
    test: {
        coverage: {provider: "v8", include: ["src/**/*.ts"], reporter: ["text-summary"],
            // The floor of `npm run test:coverage`: two points under what was measured at 1.0.0.
            thresholds: {statements: 89, branches: 82, functions: 90, lines: 92}},
    },
});
