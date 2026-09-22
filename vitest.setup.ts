import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import "@testing-library/jest-dom/vitest";

// globals: true не включаем — в тестах этого репозитория describe/expect/it
// импортируются явно. Но без глобалей Testing Library не вешает свой afterEach
// сама, и отрендеренное остаётся в документе между тестами.
afterEach(cleanup);
