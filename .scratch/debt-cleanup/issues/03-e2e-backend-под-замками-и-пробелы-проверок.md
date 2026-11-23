# 03 — E2E-backend под замками чистильщиков и браузерные пробелы публикации и возврата сети

Type: task
Status: done 2026-11-23T01:20Z
PR: #296
Blocked by: —
Source: ../spec.md (решения 2 и 4; «Зачем» — e2e-backend без замков, «Не проверено в браузере или тестом»); docs/product/critic/debt-cleanup-2026-11-23.md (замечание 2)

## Суть

Каждый из 12 e2e-прогонов (Playwright, `pnpm e2e:*`) поднимает backend на общей
`driftless_test`, и этот backend при старте сразу чистит всю базу: старые вложения, просроченную
Корзину, старые уведомления. Тесты этих чистильщиков в других worktree засевают такие строки под
advisory lock (замок Postgres по числовому ключу, который берут и отпускают сами тесты) 5005004,
5005003 и 5005002; процессные тесты берут эти замки до старта своего backend, e2e — нет. Тикет
даёт одну обёртку старта для всех 12 конфигов и проверяет её прогоном.

Тот же тикет закрывает три пробела проверок: строку «Saving…» диалога Share, страницу «Too many
requests» и ответ 304 картинки через мост Next держат только unit-тесты; ожидание записи
локальной копии перед перезагрузкой при возврате сети не держит ни один тест (замена условия на
`() => true` оставляет все 11 тестов `offline-document.test.tsx` зелёными).

## Срез работ

1. `backend/src/scripts/e2e-backend.ts`: на своём соединении с `DATABASE_URL` берёт
   `pg_advisory_lock` 5005004, 5005003, 5005002 в этом порядке (порядок процессных тестов),
   запускает `bun run src/index.ts` с переданным окружением, опрашивает `/auth/me` (401 — тоже
   ответ), после первого ответа отпускает замки и закрывает соединение, передаёт ребёнку
   `SIGTERM`/`SIGINT` и выходит с его кодом.
2. `command` всех 12 `e2e/*/playwright.config.ts` — на обёртку (сейчас везде
   `"bun run src/index.ts"`); остальное окружение конфигов не меняется.
3. `e2e/web-publishing/web-publishing.e2e.ts`, новые шаги:
   - «Saving…»: `page.route` придерживает POST server action (заголовок `Next-Action`)
     публикации; тест видит «Saving…» и `aria-disabled` у переключателя «Publish to web» и «Copy
     link», отпускает запрос, видит ответ сервера;
   - 429: 60 запросов `GET /p/<token>` через `request` с одним `X-Forwarded-For` (Next передаёт
     первый адрес как адрес клиента), затем гостевой контекст с тем же `extraHTTPHeaders` видит
     «Too many requests. Try again in a minute.» и статус ответа 200; адрес — из документационного
     диапазона (`203.0.113.x`), свой на прогон, чтобы не задеть другие шаги;
   - 304: гость открывает страницу с картинкой, перезагружает её, ответ моста
     `/api/published/<token>/attachments/<id>` — 304.
4. `frontend/src/_pages/offline-document/offline-document.test.tsx`: новый тест возврата сети —
   запись копии задержана (запись хранилища не завершается, пока тест её не отпустит), `online`
   пришёл, `reloadPage` не вызван; запись завершилась — вызван один раз.

## Где в коде

- `e2e/attachments/playwright.config.ts:74–89` (`webServer` backend), та же строка `command` в
  `e2e/{account,comments,dark-theme,export-import,full-text-search,google-sign-in,history,notifications,spaces,version-diff,web-publishing}/playwright.config.ts`.
- `backend/src/packages/account/account-process.test.ts:74` (замки 5005004, 5005003, 5005002 до
  старта процесса — образец), `backend/src/scripts/benchmark-document-attachments.ts:117`, `:317`.
- `e2e/web-publishing/web-publishing.e2e.ts:181` (единственный тест), `:232–253` (гостевой
  контекст).
- `frontend/src/_pages/document-editor/libs/components/share-dialog/publish-to-web-section.tsx:168`
  (`aria-disabled={isSaving}`).
- `frontend/next.config.ts:23–34` (заголовки `/p` и `/api/published`).
- `frontend/src/_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx:1440–1462`
  (`createNow`, `waitUntilWritten(…, OFFLINE_RETURN_WRITE_TIMEOUT)`, `reloadPage`).
- `frontend/src/_pages/offline-document/offline-document.test.tsx:290–345` (тесты возврата сети).

## Тесты

Сначала падающий: тест пункта 4 при условии ожидания `() => true` красный (временная правка
проверяется и откатывается, вывод — в «Результат»). E2E-шаги проверяются прогоном.

## Критерии приёмки

- [ ] Все 12 конфигов стартуют backend через обёртку: `grep -c 'bun run src/index.ts' e2e/*/playwright.config.ts`
      — везде 0, `grep -l 'e2e-backend' e2e/*/playwright.config.ts | wc -l` — 12.
  - evidence: test-run pass · `grep -c "bun run src/index.ts" e2e/*/playwright.config.ts` 0 in all 12, `grep -l e2e-backend` 12 files, exit 0 · mac - · b839b78a7d395a971cb30949d5b3fc5e09e15f82
- [ ] `pnpm e2e:web-publishing` exit 0 через обёртку; во время старта
      `select objid from pg_locks where locktype = 'advisory'` показывает 5005004, 5005003,
      5005002, после первого ответа backend их нет; после прогона `pgrep -f "src/index.ts"` не
      находит процесса этого прогона (вывод — в «Результат»).
  - evidence: test-run pass · `pnpm e2e:web-publishing` exit 0 via the wrapper, advisory locks 5005002/3/4 held at start and none after the first answer · mac - · b839b78a7d395a971cb30949d5b3fc5e09e15f82
- [ ] В `pnpm e2e:web-publishing` есть шаги «Saving…» (с `aria-disabled`), страница «Too many
      requests» со статусом 200 и 304 картинки через мост (`grep -c "Saving…\|Too many requests\|304"
      e2e/web-publishing/web-publishing.e2e.ts` больше 0, прогон зелёный).
  - evidence: test-run pass · `pnpm e2e:web-publishing` exit 0 with the Saving, Too many requests and 304 steps · mac - · b839b78a7d395a971cb30949d5b3fc5e09e15f82
- [ ] Новый тест возврата сети зелёный и красный при условии `() => true`
      (`pnpm exec vitest run frontend/src/_pages/offline-document/offline-document.test.tsx`).
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/_pages/offline-document/offline-document.test.tsx` exit 0, red under the () => true edit · mac - · b839b78a7d395a971cb30949d5b3fc5e09e15f82

## Проверка

- `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
- `pnpm e2e:web-publishing` — exit 0 (порты 3100/3101, свои процессы останавливаются; dev-сервер
  владельца на 3000 не трогать).
- Один любой другой e2e-прогон (например `pnpm e2e:comments`) — exit 0 через обёртку.

## Вне тикета

- Тест, связывающий `DocumentTile` и `OfflineDocumentTile` (тикет 04).
- Возврат сети при упавшем только backend (спека, «Вне эпика»).
- CI для e2e (решение владельца).

## Результат

Реализовано в ветке `debt-cleanup/03`.

- Обёртка `backend/src/scripts/e2e-backend.ts`; `command` всех 12 конфигов — на неё
  (`grep -c 'bun run src/index.ts' e2e/*/playwright.config.ts` — везде 0, `grep -l 'e2e-backend' … | wc -l` — 12).
  `timeout` backend-записи в конфигах поднят с 60 до 150 с: ожидание замков входит в него.
- Замки при старте: сэмплирование `pg_locks` во время запуска обёртки показало
  `locks=[5005002,5005003,5005004] answering=no`, после первого ответа `locks=[none]`; после SIGTERM обёртка вышла
  с кодом 0, процесса `src/index.ts` этого запуска не осталось (`pgrep` нашёл только чужой backend на 3101).
- `pnpm e2e:web-publishing` exit 0 (1 passed, 31.6 s) и `pnpm e2e:spaces` exit 0 (1 passed) через обёртку.
  Порты 3100/3101 занимала чужая сессия, прогоны шли на 3200/3201 (`E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT`).
- В `web-publishing.e2e.ts` шаги: 304 картинки на перезагрузке гостя, страница «Too many requests» со статусом 200
  (всплеск из 100 запросов, а не 60: лимитер пополняется по запросу в секунду, 60 подряд могли бы пройти), «Saving…» с
  `aria-disabled` у переключателя и «Copy public link» (придержан первый server action после клика «Update published
  version»).
- Тест возврата сети: `waits for the local copy to be written before it reloads`. При временной замене условия
  `waitUntilWritten` на `() => true` красный (`expected "vi.fn()" to not be called at all, but actually been called
  1 times`, 1 failed | 11 passed), после отката 12 passed.
- Найдено вне тикета: `pnpm e2e:comments` падает на `expect(trashed.status).toBe(204)` (`comments.e2e.ts:371`):
  `POST /documents/trash` отвечает 200 `{ unpublishedIds }` с web-publishing/02. Тот же устаревший 204 в
  `full-text-search.e2e.ts:273` и `attachments.e2e.ts:359`. Не правилось.
