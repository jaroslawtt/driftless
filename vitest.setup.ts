import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import "@testing-library/jest-dom/vitest";

// globals: true не включаем — в тестах этого репозитория describe/expect/it
// импортируются явно. Но без глобалей Testing Library не вешает свой afterEach
// сама, и отрендеренное остаётся в документе между тестами.
afterEach(cleanup);

// jsdom не реализует ResizeObserver, а примитивы Radix (чекбокс на форме
// регистрации) меряют себя через него и падают на маунте. Заглушки достаточно:
// размеры в тестах не проверяются, нужен сам факт наличия API.
class ResizeObserverStub {
  public observe(): void {}
  public unobserve(): void {}
  public disconnect(): void {}
}

globalThis.ResizeObserver ??= ResizeObserverStub;
