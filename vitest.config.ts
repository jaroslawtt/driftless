import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Общие исключения: список тот же, что в eslint.config.js.
const EXCLUDE = [
  "**/node_modules/**",
  "**/build/**",
  "**/.next/**",
  // vendored agent skills, not project source
  "**/.agents/**",
  // рабочие деревья тикетов лежат внутри репозитория
  ".claude/worktrees/**",
];

export default defineConfig({
  test: {
    // Два окружения в одном прогоне. environmentMatchGlobs, которым это делалось
    // раньше, в vitest 4 убран, и развести их можно только проектами.
    projects: [
      {
        // Контракты в shared — обычный TypeScript, DOM им не нужен: в node они
        // стартуют мгновенно, а jsdom на каждый файл стоит заметных миллисекунд.
        test: {
          name: "shared",
          environment: "node",
          include: ["shared/**/*.test.ts"],
          exclude: EXCLUDE,
        },
      },
      {
        resolve: {
          // tsconfig.paths vitest не читает: алиасы frontend'а задаются здесь.
          alias: {
            "~": fileURLToPath(new URL("./frontend/src", import.meta.url)),
            "@shared": fileURLToPath(new URL("./shared/src", import.meta.url)),
          },
        },
        test: {
          name: "frontend",
          environment: "jsdom",
          include: ["frontend/**/*.test.{ts,tsx}"],
          exclude: EXCLUDE,
          setupFiles: ["./vitest.setup.ts"],
        },
      },
    ],
  },
});
