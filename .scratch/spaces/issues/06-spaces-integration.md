# 06 — Сквозные проверки пространств: реальный процесс, `pnpm e2e:spaces`, повторная проверка замера (integration)

Type: task
Status: done 2026-11-16T00:58Z
PR: #144
Branch: spaces/06
Blocked by: 05
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Проверить пространства целиком: отдельный процесс backend с HTTP и
y-websocket клиентами и браузерный сценарий двух пользователей. Замер
`bench:spaces` сделан в тикете 03; здесь его только перезапускают на
готовом эпике и сверяют с числами 03. Тесты тикетов 02–05 этим не
заменяются.

## Срез работ

1. Тест на реальном процессе по образцу
   `collaboration-history-process.test.ts` и
   `collaboration-search-process.test.ts`: отдельный процесс backend на
   `driftless_test`, владелец и участник по HTTP и websocket. Сценарии:
   вход по ссылке пространства, открытие документа с ролью пространства,
   перенос нового документа в пространство (доступ появляется), перенос
   наружу (соединение закрыто 4403, 404 на документ, `…/versions`,
   `…/comments`), понижение роли пространства (4000), две роли (действует
   большая), удаление участника, корзина и restore (место сохраняется,
   участник не видит документ в корзине), purge, удаление непустого
   пространства (409), поиск с `space` без чужих документов и фрагментов.
2. Playwright-сценарий `e2e/spaces/` на инфраструктуре `e2e/history/`
   (свои порты 3100/3101 через `E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT`,
   миграция `driftless_test`, удаление только своих пользователей по
   префиксу email `e2e-spaces-<tag>-` скриптом
   `backend/src/scripts/e2e-spaces-database.ts`): владелец создаёт
   пространство и папку, переносит документы через «Move to space»,
   открывает ссылку; второй пользователь входит, видит пространство в
   боковой панели, правит документ; владелец переносит документ наружу —
   у второго редактор показывает окончательный статус, документа нет в
   списке. Снимки — в `e2e/spaces/results/` (уже покрыт правилом `e2e/**/results/` в `.gitignore`).
3. Скрипт `"e2e:spaces": "playwright test -c e2e/spaces/playwright.config.ts"`
   в корневом `package.json`; не часть `pnpm test`, проверки и CI, как
   `e2e:history`.
4. Повторная проверка замера: перезапустить `pnpm --filter
@driftless/backend bench:spaces` (скрипт из тикета 03) после 04 и 05 и
   сверить с числами тикета 03; заметное ухудшение — вопрос владельцу.
5. `CLAUDE.md`: команда `e2e:spaces`, что она проверяет;
   `.scratch/spaces/spec.md` — отметить «Готово, когда».

## Где в коде

- `backend/src/packages/collaboration/collaboration-history-process.test.ts`,
  `collaboration-search-process.test.ts` — образцы; новый
  `backend/src/packages/collaboration/collaboration-spaces-process.test.ts`.
- `e2e/history/playwright.config.ts`, `e2e/history/global-teardown.ts`,
  `e2e/history/history-restore.e2e.ts`, `e2e/full-text-search/` — образцы;
  новые `e2e/spaces/playwright.config.ts`, `global-teardown.ts`,
  `spaces.e2e.ts`.
- `backend/src/scripts/e2e-history-database.ts`,
  `e2e-full-text-search-database.ts` — образцы; новый
  `backend/src/scripts/e2e-spaces-database.ts`.
- `backend/src/scripts/benchmark-spaces.ts` (из тикета 03) — только запуск.
- `package.json` (корень), `e2e/tsconfig.json`.
- `CLAUDE.md`.

## Тесты

Сам тикет — тесты. Запуск: `pnpm --filter @driftless/backend test`
(с новым тестом процесса), `pnpm e2e:spaces`, `pnpm --filter
@driftless/backend bench:spaces`; коды выхода и вывод записаны в тикет.

## Критерии приёмки

- [x] Тест на реальном процессе проходит все сценарии пункта 1.
  - evidence: review pass · PR #144 · - - · ebb76492a7a92f6cd91e4d5a15ede643afae0ebe
- [x] `pnpm e2e:spaces` проходит на чистом `driftless_test` и удаляет
      только своих пользователей.
  - evidence: review pass · PR #144 · - - · ebb76492a7a92f6cd91e4d5a15ede643afae0ebe
- [x] Повторный `bench:spaces` записан рядом с числами тикета 03;
      расхождение вынесено владельцу.
  - evidence: review pass · PR #144 · - - · ebb76492a7a92f6cd91e4d5a15ede643afae0ebe
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test` — коды выхода 0 записаны.
  - evidence: review pass · PR #144 · - - · ebb76492a7a92f6cd91e4d5a15ede643afae0ebe
- [x] `CLAUDE.md` описывает команду `e2e:spaces`.
  - evidence: review pass · PR #144 · - - · ebb76492a7a92f6cd91e4d5a15ede643afae0ebe

## Результат

Сделано: `collaboration-spaces-process.test.ts` (5 сценариев на отдельном
процессе backend: вход по ссылке и открытие документа с ролью пространства,
перенос внутрь и наружу — 4403 и 404 на документ, `…/versions`, `…/comments`,
понижение роли — 4000, две роли — действует большая, удаление участника,
корзина/restore/purge, удаление непустого пространства — 409
`space-not-empty`, поиск с `space` без чужих документов и фрагментов),
`e2e/spaces/` (`playwright.config.ts`, `global-teardown.ts`, `spaces.e2e.ts`),
`backend/src/scripts/e2e-spaces-database.ts`, скрипт `e2e:spaces`, раздел в
`CLAUDE.md`, «Готово, когда» в `spec.md` отмечено. Дефектов продукта тесты не
нашли, код продукта не менялся.

Запуски (exit code 0 у всех):

- `pnpm --filter @driftless/backend test src/packages/collaboration/collaboration-spaces-process.test.ts` —
  `5 pass, 0 fail, 181 expect() calls`.
- `pnpm e2e:spaces` — `1 passed (15.6s)`, `Throwaway users deleted: 2`.
- `pnpm lint` 0 (10 предупреждений `explicit-function-return-type`, как в
  соседних e2e), `pnpm typecheck` 0, `pnpm test` 0 (`609 pass, 0 fail` у
  backend).

Замер `bench:spaces` (exit 0, 2000 документов, 49 участников) рядом с
тикетом 03:

| Измерение | 03 | 06 |
| --- | --- | --- |
| перенос 50 документов внутрь, медиана | 63.9 мс | 64.4 мс |
| перенос наружу | 16.5 мс | 16.9 мс |
| вход 50-го участника | 49.2 мс | 49.8 мс |
| удаление участника | 17.6 мс | 17.1 мс |
| запись комнаты отдельно | 0.6 мс | 0.6 мс |
| запись комнаты во время пересчёта | 0.7 мс | 0.8 мс |
| первая запись открытой комнаты во время входа | 31.6 мс | 34.3 мс |
| `GET /documents?space=` владелец / участник | 9.6 / 39.3 мс | 9.4 / 41.8 мс |

Расхождения в пределах шума (до 3 мс, p95 в 03 и здесь близки); заметного
ухудшения нет, вопроса владельцу нет.

Решено без владельца — подтвердить:

- Участник, потерявший доступ, на экране пространства попадает на список без
  пространства (решение тикета 05), тест проверяет редирект (URL без `space`),
  а не 404.
- Ссылка пространства включается в браузере через «Share space», но роль
  «Can edit» выставлена `PUT /spaces/:id/share-link` по API: сценарий проверяет
  участника-редактора, а выбор роли в `Select` покрыт тестами тикета 05.
- Экран пространства показывает и документы его папок (так работает список
  с `space`), поэтому перенос в папку проверен на экране папки.
- Сценарий и тест процесса не покрывают «пользователь с доступом только к
  документу не видит имени пространства» — это закрыто тестами тикета 02;
  в тесте процесса проверено, что `GET /spaces` участника не несёт email.

Проверка (verify-06, PR #144, голова ebb7649): VERIFIED. Проверяющий сам
перезапустил тест процесса (5 pass) и `pnpm e2e:spaces` (1 passed, удалены 2
своих пользователя, порты 3100/3101 свободны до и после); каждый сценарий
шага 1 проверен утверждениями; мутанты без `onMemberRemoved` и без
`onRoleChanged` краснят тест процесса; очистка e2e удаляет только свой
префикс. Повтор `bench:spaces` проверяющий не повторял — числа выше
исполнителя.

Наблюдение (низкое): после переноса документа наружу у участника список
«Recent» в боковой панели держит документ до перезагрузки
(`06-member-final-status.png`); редактор показывает окончательный статус,
список и API документ уже не отдают. E2E это не проверяет.

gate: VERIFIED — PR #144, merge-коммит `4b4128b`. Эпик закрыт 6/6.
