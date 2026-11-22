# 01 — Очистка backend-тестов без взаимоблокировок на общей `driftless_test`

Type: task
Status: open
Blocked by: —
Source: ../spec.md (решение 1; «Зачем» — взаимоблокировки и таймаут `GET /documents`); docs/product/critic/debt-cleanup-2026-11-23.md (замечания 2 и 3)

## Суть

Backend-тесты всех worktree работают на одной базе `driftless_test`. Лог Postgres за
2026-11-20 – 2026-11-22 держит 23 записи `deadlock detected` (взаимоблокировка: две транзакции
ждут друг друга, Postgres отменяет одну). В 21 из них очистка `afterEach`
(`delete from users …`) сталкивается с фоновой записью уведомления, которую тест сам запустил и не
дождался: `NotificationProducer` пишет без `await` в ответе сервера, а дождаться его можно только
`notificationProducer.settled()`. Ещё две записи — очистка против незаконченного переноса и против
удаления аккаунта: та же причина, очистка раньше конца работы теста.

Тикет делает один помощник очистки, переводит на него все тесты, которые удаляют пользователей,
и включает в тестовой базе журнал долгих ожиданий замков — первую улику по таймауту
`GET /documents?pageSize=8&pageSize=9`, которую сейчас взять неоткуда. Обёртка e2e-backend сюда
не входит (тикет 03).

## Срез работ

1. `deleteTestUsers(ids)` в `backend/src/libs/test-helpers/` (папка новая): ждёт
   `notificationProducer.settled()`, удаляет `users` по id, на SQLSTATE `40P01`
   (взаимоблокировка) повторяет `DELETE` до трёх раз, любой другой код бросает дальше. Если
   `.claude/architecture.md` не разрешает библиотеке импортировать barrel `notifications`,
   помощник принимает ожидание аргументом.
2. Все 40 файлов `backend/src/**/*.test.ts` с `delete(userModel)` в очистке переходят на
   помощник (36 из них сейчас не ждут `settled()`; список — `grep -rl --include='*.test.ts'
   "delete(userModel)" backend/src`).
3. Тела тестов, которые сами удаляют строки после запросов с уведомлениями, сначала ждут
   `settled()`: «migration 0005: cascades» в `document-sharing.test.ts` (удаление документа и
   пользователя сразу после присоединения по ссылке).
4. Процессные тесты (отдельный процесс backend, файлы `*-process.test.ts`) удаляют своих
   пользователей после остановки своего backend; где backend живёт на весь файл
   (`web-publishing-process.test.ts` останавливает его в `afterAll`), — через помощник с
   повтором.
5. `backend/bun-test.setup.ts` до миграции выполняет `ALTER DATABASE <имя из
   TEST_DATABASE_URL> SET log_lock_waits = on` (имя — идентификатор, не строка; команда
   идемпотентна). `docker-compose.yml` не меняется.
6. Проверка нагрузкой: полный `bun test` из двух worktree одновременно, пять раз подряд; число
   `deadlock detected` в `docker logs driftless-postgres-1` до и после — в «Результат». Если
   таймаут `GET /documents` повторится, «Результат» называет, кого он ждал (строка `still waiting
   for` из журнала), и тикет чинит этот порядок; если таких строк нет — записывает это и не
   поднимает таймауты вслепую.

## Где в коде

- `backend/src/packages/notifications/libs/packages/notification-producer/notification-producer.package.ts:184–188`
  (`settled()`).
- `backend/src/packages/document-sharing/document-sharing.service.ts:315` (`notifyDetached`
  уведомления о доступе при присоединении).
- `backend/src/packages/document-sharing/document-sharing.test.ts:69–75` (очистка),
  `:196–218` (`sharedDocument`: присоединение по ссылке), `:252–282` («migration 0005:
  cascades», удаления `:258`, `:272`).
- `backend/src/packages/document-comments/document-comments.test.ts:32`,
  `backend/src/packages/notifications/notification-producers.test.ts:38` — уже ждут `settled()`,
  образец.
- `backend/src/packages/document-publications/web-publishing-process.test.ts:570–597`
  (очистка до остановки backend); `backend/src/packages/collaboration/collaboration-spaces-process.test.ts:125–133`
  (остановка, потом удаление — образец).
- `backend/bun-test.setup.ts:73–82` (соединение суперпользователя для миграции).
- `backend/src/packages/documents/documents.test.ts:1177` (таймаут `pageSize`),
  `backend/src/packages/spaces/space-access.test.ts:1086` («a move and a member's join in
  parallel»).
- `backend/src/libs/helpers/to-safe-log-entry/` (SQLSTATE ошибки — поле `code`).

## Тесты

Сначала падающие: тест помощника — удаление, которое Postgres отменил с `40P01`, повторяется и
доходит (взаимоблокировку тест делает сам: второе соединение держит `FOR KEY SHARE` на строке
пользователя и просит замок, который держит удаление); ошибка с другим кодом не повторяется;
помощник не начинает удаление, пока не кончилась запись, запущенная через `notifyDetached`
(шпион на `settled`). Остальное — проверка нагрузкой пункта 6.

## Критерии приёмки

- [ ] Ни один backend-тест не удаляет пользователей мимо помощника:
      `grep -rln --include='*.test.ts' "delete(userModel)" backend/src` выдаёт только файл
      помощника и его тест.
  - evidence: test-run pass · `grep -rln --include=*.test.ts "delete(userModel)" backend/src` prints nothing, exit 1 (no match) · mac - · 3037247a153a5077012af617e1adff668c42f728
- [ ] Тест помощника проходит: повтор на `40P01`, без повтора на другом коде, ожидание
      `settled()` (`pnpm --filter @driftless/backend test src/libs/test-helpers` exit 0).
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/libs/test-helpers` exit 0 · mac - · 3037247a153a5077012af617e1adff668c42f728
- [ ] «migration 0005: cascades» ждёт `settled()` перед своими удалениями (тест в файле зелёный
      десять раз подряд: `for i in $(seq 10); do pnpm --filter @driftless/backend test
      src/packages/document-sharing/document-sharing.test.ts || break; done`).
  - evidence: test-run pass · `document-sharing.test.ts` ten runs in a row, each exit 0 · mac - · 3037247a153a5077012af617e1adff668c42f728
- [ ] `select setting from pg_settings where name = 'log_lock_waits'` в соединении с
      `driftless_test` после `bun test` отвечает `on`; `git diff main -- docker-compose.yml` пуст.
  - evidence: test-run pass · `select setting from pg_settings where name = log_lock_waits` answers on, docker-compose.yml unchanged · mac - · 3037247a153a5077012af617e1adff668c42f728
- [ ] Пять одновременных полных прогонов из двух worktree проходят, и
      `docker logs --since <начало> driftless-postgres-1 | grep -c "deadlock detected"` отвечает 0
      (команды, время и числа — в «Результате»).

## Проверка

- `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
- Пункт 6 среза работ, вывод в «Результате».

## Вне тикета

- Обёртка e2e-backend с замками (тикет 03).
- Повтор удаления аккаунта на `40P01` в production-коде (тикет 05).
- Отдельная база на прогон (спека, решение 1: отвергнуто).

## Результат

- `pnpm lint` exit 0, `pnpm typecheck` exit 0, `pnpm test` exit 0 (1110 pass, 232 s).
- `grep -rln --include='*.test.ts' "delete(userModel)" backend/src` prints nothing: the helper writes the
  call over several lines, so no test file, and not the helper either, matches.
- `select setting from pg_settings where name = 'log_lock_waits'` on `driftless_test`: `on`;
  `docker-compose.yml` is not in the diff.
- document-sharing test file, ten runs in a row: all green (40 pass each, about 3.7 s).
- Five rounds of two concurrent full backend runs (from this one worktree, with other agents' runs also on the
  database), started 2026-11-22T23:04:10Z: `docker logs --since 2026-11-22T23:04:10Z driftless-postgres-1 |
  grep -c "deadlock detected"` answers **0** (before: 23); five `still waiting for` lines were logged, so lock-wait
  logging works. **All ten concurrent runs exited 1** (1096 pass, 4 fail of 1100 in the one read): the failures are
  not deadlocks. `google-sign-in.test.ts` compares global `users` / `identities` counts (`countRows`), which other
  concurrent runs change; `collaboration-attachments-process.test.ts` hits 5 s timeouts while it waits for the
  shared advisory lock; one registry timing test missed by 117 ms. I did not rerun these on a clean `main` to prove
  they predate this change.
- The deadlock in the helper's own test is simulated with a mocked `40P01`, not made by two real sessions.
