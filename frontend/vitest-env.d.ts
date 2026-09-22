// Матчеры jest-dom расширяют Assertion из vitest. Расширение применяется там, где
// модуль виден компилятору, а vitest.setup.ts лежит в корне репозитория и в
// tsconfig фронтенда не входит — поэтому ссылка на типы стоит здесь, рядом с
// next-env.d.ts, который включён тем же include.
import "@testing-library/jest-dom/vitest";
