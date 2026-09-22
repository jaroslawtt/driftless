import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Один конфиг на монорепозиторий: тест пока один, а разъехаться отдельные
    // конфиги по пакетам успеют всегда.
    include: ["**/*.test.ts"],
    exclude: [
      "**/node_modules/**",
      "**/build/**",
      "**/.next/**",
      // vendored agent skills, not project source (тот же список, что в eslint.config.js)
      "**/.agents/**",
      // рабочие деревья тикетов лежат внутри репозитория
      ".claude/worktrees/**",
    ],
  },
});
