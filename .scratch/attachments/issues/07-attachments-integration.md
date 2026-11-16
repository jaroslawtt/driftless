# 07 — Интеграционная проверка вложений: тесты на реальном процессе и pnpm e2e:attachments (integration)

Type: task
Status: open 2026-11-16T00:00Z
Branch: attachments/07
Blocked by: 05, 06
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Проверить эпик целиком на отдельном процессе бэкенда и в двух браузерах, по
образцу version-history/07, comments/06 и spaces/06. Тест не добавляет
поведения, только проверяет.

## Срез работ

1. `collaboration-attachments-process.test.ts` в `backend/src/packages/collaboration/`:
   отдельный процесс (строгий режим, `driftless_test`, временный
   `ATTACHMENTS_DIR`), HTTP и клиенты y-websocket, как
   `collaboration-comments-process.test.ts`. Сценарии: владелец и редактор
   загружают и скачивают, наблюдатель скачивает и получает 403 на загрузку;
   узел, вставленный после загрузки, доходит до всех; корзина — 404 для всех
   включая владельца, восстановление возвращает файл; удалённый участник — 404;
   purge удаляет файл с диска; версия истории хранит узел, восстановление с
   удалённым файлом даёт 404 на скачивание и не ломает документ; уборщик не
   трогает файл из версии; пределы (файл, документ, владелец) с кодами;
   SVG, HTML, PDF — только скачивание, `nosniff`; PNG под именем `x.svg`
   отдаётся как PNG inline; имена с `../`; обрыв загрузки (TCP-реле) не
   оставляет строки и временного файла; ничего из имён и тел не попадает в
   `documents.search_text`, выдержку и логи.
2. `e2e/attachments/` (`playwright.config.ts`, `attachments.e2e.ts`,
   `global-teardown.ts`) на портах 3100/3101 как `e2e/history/`, свой
   временный `ATTACHMENTS_DIR`, пользователи `e2e-attachments-<tag>-`; сценарий
   с владельцем и наблюдателем: вставка картинки из меню «/» и перетаскиванием,
   заглушка и ход, наблюдатель видит картинку без перезагрузки, файл
   скачивается (проверка имени и содержимого), отказ на файл больше предела,
   отказ на черновике до создания документа, офлайн, корзина (картинка 404 и
   «Файл недоступен»), снимки в `e2e/attachments/results/` (уже в `.gitignore`
   через `e2e/**/results/`).
3. `backend/src/scripts/e2e-attachments-database.ts` (миграция перед запуском,
   удаление только своих пользователей, очистка временного каталога);
   скрипт `e2e:attachments` в корневом `package.json`.
4. Записать результаты замеров тикета 06 и спайка тикета 04 в итог эпика.
5. `CLAUDE.md`: раздел проверки вложений рядом с «Verification of comments».
6. Долг из проверок тикетов 02 и 04: тест двух параллельных загрузок на пределе
   документа и на квоте владельца (ожидается один 201 и один 409: без него
   удаление `lockDocument` или `lockOwner` в `document-attachment.service.ts`
   оставляет тесты зелёными); конец пути в шаблоне вложений `matcher` в
   `frontend/src/proxy.ts`; отмена тела ответа бэкенда на 304 в
   `attachments-bridge.ts`.

## Где в коде

- новый `backend/src/packages/collaboration/collaboration-attachments-process.test.ts`
  (образцы: `collaboration-comments-process.test.ts`,
  `collaboration-history-process.test.ts`).
- новый `e2e/attachments/` (образцы: `e2e/history/`, `e2e/spaces/`),
  `e2e/tsconfig.json`.
- новый `backend/src/scripts/e2e-attachments-database.ts` (образец:
  `e2e-spaces-database.ts`).
- корневой `package.json` — `e2e:attachments`.
- `CLAUDE.md`.

## Тесты

Это сам тикет тестов. Серверный тест входит в `pnpm test`; Playwright-прогон
`pnpm e2e:attachments` не входит в `pnpm test`, шлюз и CI (как `e2e:history`).

## Критерии приёмки

- [ ] Серверный тест на отдельном процессе зелёный и покрывает все сценарии
      пункта 1.
- [ ] `pnpm e2e:attachments` проходит с владельцем и наблюдателем и сохраняет
      снимки.
- [ ] После прогонов в `driftless_test` и во временном каталоге не остаётся
      строк и файлов прогона.
- [ ] Цифры замера уборщика и результат спайка записаны в итог эпика.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные; `CLAUDE.md` обновлён.
