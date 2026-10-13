# 05 — Ошибки frontend lint (правила React Compiler) и lint в общих проверках

Type: task
Status: claimed — 2026-10-14
Blocked by: —
Source: `pnpm --filter @driftless/frontend lint` на `main` (f631d56) выходит с кодом 1:
12 ошибок правил `eslint-plugin-react-hooks`, которые понимают React Compiler; тикеты
collaboration/03 и 04 («Решения»: `pendingChanges`, `knownClientIds` и Awareness рядом с
Y.Doc), collaboration-debt/02

## Суть

Frontend lint (`frontend/eslint.config.mjs`, `eslint-config-next`) не входит ни в
корневой `pnpm lint`, ни в gate, поэтому ошибки копились незамеченными. React Compiler
в `next.config.ts` не включён, и сегодня в работе ничего не ломается, но правила
указывают на места, где компонент держит изменяемые данные там, где React считает их
неизменными.

- `react-hooks/refs` ×8 — `document-save-provider.tsx`: Awareness страницы создаётся
  ленивым `useRef` (тикет collaboration/04: инициализатор `useState` в StrictMode
  вызывается дважды, и выброшенное Awareness оставило бы 3-секундный `setInterval`), а
  `awarenessRef.current` читается при render.
- `react-hooks/immutability` ×3 — там же: счётчики `pendingChanges`
  (`createPendingChanges`) лежат в `useState`, а `create` и эффект нового документа
  меняют их поля.
- `react-hooks/rules-of-hooks` ×1 — `document-editor.test.tsx`: helper
  `useFakeTimeouts` назван как hook и вызывается из обычной функции.
- `react-hooks/incompatible-library` — предупреждение (не ошибка) в форме регистрации:
  `watch` из react-hook-form. Остаётся, записывается в `CLAUDE.md`.

Исправить без `eslint-disable` и без изменения поведения, затем сделать frontend lint
частью корневого `pnpm lint`, чтобы gate его ловил.

## Где в коде

- `frontend/src/_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx`
- `frontend/src/_pages/document-editor/document-editor.test.tsx` — только имя helper
- `package.json` (корень) — скрипт `lint`
- `frontend/eslint.config.mjs` — игнор вендорных `.agents/**`, как в корневом конфиге
- `CLAUDE.md` — раздел «Linting & formatting»

## Тесты

- Существующие тесты проходят без изменений (кроме переименования helper), в том числе
  тест StrictMode в `document-save-provider.test.tsx`: одно Awareness, один таймер
  проверки, уничтожается после размонтирования.
- Проверка, которая была красной: `pnpm lint` после подключения frontend lint выходит с
  кодом 1 до исправлений и с кодом 0 после.

## Критерии приёмки

- `pnpm --filter @driftless/frontend lint` — код выхода 0, без `eslint-disable`.
- Корневой `pnpm lint` запускает и frontend lint, корневой `--fix` сохраняется.
- `pnpm typecheck && pnpm lint && pnpm test` — код выхода 0; `gate.sh fast` — 0.
- Поведение не меняется: свои неподтверждённые правки считаются по обновлениям и
  подтверждаются ack по порядку; `knownClientIds` и Awareness страницы живут рядом с
  Y.Doc всю жизнь страницы; в StrictMode одно Awareness на провайдер, на сервере ни
  одного; `sendAfterLeaving`, `setTimeout(0)` перед `replaceState` и смена ключа после
  200 первой попытки — без изменений.

## Решения
