# 03 — Доступ пространства: участники, ссылка и пересчёт ролей в `document_members` (backend)

Type: task
Status: done 2026-11-16T00:14Z
PR: #140
Branch: spaces/03
Blocked by: 04
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Участник пространства получает его роль на каждый документ в нём, включая
перенесённые позже. По принятому решению (развилка 1, вариант C) роль
пространства записывается в `document_members` второй ролью-источником,
так что проверки доступа документов, комментариев, истории и комнат не
меняются. Тикет идёт после 04 (часть владельца в интерфейсе): у них нет
общих файлов, кроме `CLAUDE.md`. Здесь же замер `bench:spaces`, который
подтверждает или меняет предварительный предел документов в пространстве.

## Срез работ

1. Модели `space_members` (`(space_id, user_id)`, `role` с check
   `viewer | editor`, `created_at`, каскады; имя по ADR-0020) и `space_share_links`
   (`space_id` первичный ключ, `token` уникальный из `generate()` пакета
   token, `role`).
2. `document_members`: `direct_role` и `space_role` (nullable, check «хотя
   бы одна»), `role` — большая из двух. Миграция переносит текущий `role` в
   `direct_role`. Существующие маршруты ADR-0008 (`PATCH` / `DELETE`
   участника документа, вход по ссылке документа) правят только
   `direct_role`; `DELETE` участника, у которого остаётся `space_role`,
   оставляет строку с ролью пространства.
3. Один пересчёт (`space-access` внутри `document-sharing` или нового
   `spaces`, по ADR) в транзакции под блокировкой строк документов в
   порядке id: вход в пространство, смена роли участника пространства, его
   удаление, перенос документа в пространство и из него (вызывается из
   `POST /documents/move` тикета 02). Новая строка получает
   `history_floor = lastHistorySequence + 1` (ADR-0017), существующая
   сохраняет свою. Строка без обеих ролей удаляется.
4. После коммита — `IDocumentAccessListener.onRoleChanged` /
   `onMemberRemoved` для каждой пары «документ, пользователь», у которой
   изменилась действующая роль. Реестр комнат закрывает соединения 4000 /
   4403 существующим путём.
5. Маршруты владельца пространства (404 без доступа, 403 участнику):
   `GET /spaces/:id/sharing` (ссылка и участники с email),
   `PUT /spaces/:id/share-link { role }`, `POST …/share-link/regenerate`,
   `DELETE …/share-link`, `PATCH` и `DELETE /spaces/:id/members/:userId`.
   Вход: `POST /space-links/:token/join` → `{ spaceId, access }`; токен не
   той формы — 404 без запроса к базе; владелец ничего не пишет.
6. `GET /spaces` возвращает и пространства, где пользователь участник
   (`access`, имя владельца, без участников). `space` в элементе списка и
   ответе документа — для владельца и участников пространства; участнику
   только документа — `null`. Фильтр `space` работает для участника.
7. Предел участников из ADR (409 с `code`). Контракты — в
   `shared/src/packages/spaces/`.
8. Замер `pnpm --filter @driftless/backend bench:spaces`
   (`backend/src/scripts/benchmark-spaces.ts`, на тестовой базе, как
   `bench:document-search-write`; не часть `bun test`): вход участника
   (пересчёт) и перенос 50 документов на пространстве из 2000 документов и
   50 участников — время транзакции (медиана и p95) и число записанных
   строк `document_members`. Отдельно — влияние на одновременную запись
   комнаты: пересчёт блокирует строки документов, а
   `document-comment.repository.ts` (строки 75–76) строку документа не
   блокирует именно потому, что блокировка задержала бы запись комнаты.
   Замерить задержку `saveCollaborationState` документа пространства во
   время пересчёта. По результату — подтвердить или поменять константу
   предела документов из тикета 02 и, если нужно, разбить пересчёт на
   партии; записать числа в тикет и в `CLAUDE.md`. Если числа противоречат
   ADR — вынести новый предел владельцу вопросом.
9. `CLAUDE.md`: модель двух ролей, маршруты, пересчёт, приватность, замер.

## Где в коде

- `backend/src/packages/document-sharing/document-member.model.ts`,
  `document-sharing.repository.ts` (вставка с `history_floor`, строки ~171–180),
  `document-sharing.service.ts` (`updateMember`, вход по ссылке, слушатель),
  `share-link.controller.ts`.
- `backend/src/packages/document-sharing/libs/interfaces/document-access-listener.interface.ts`.
- `backend/src/packages/spaces/` (из тикета 02) — модели, сервис, контроллер,
  новый контроллер ссылок пространства.
- `backend/src/packages/documents/document.repository.ts` — `space` в
  ответе для участника пространства.
- `backend/src/packages/collaboration/collaboration.ts` — подключение
  слушателя (проверить, что новые вызовы идут через тот же barrel).
- `shared/src/packages/spaces/`, `shared/src/index.ts`.
- `backend/drizzle/` — сгенерированная миграция.
- `backend/src/scripts/benchmark-document-search-write.ts` — образец; новый
  `backend/src/scripts/benchmark-spaces.ts`; `backend/package.json`
  (скрипт `bench:spaces`).
- `backend/src/packages/document-comments/document-comment.repository.ts`
  (строки 75–76) — почему строку документа не блокируют;
  `backend/src/packages/documents/document.repository.ts`
  (`saveCollaborationState`) — запись комнаты, задержку которой меряем.
- `CLAUDE.md`.

## Тесты

PostgreSQL: вход по ссылке пространства даёт роль на все его документы и на
перенесённый позже; две роли — действует большая; `DELETE` участника
документа оставляет роль пространства; удаление участника пространства и
перенос документа наружу удаляют строку без прямой роли; `history_floor`
новой строки и сохранение у существующей; повторный вход — новая граница;
участник видит документ, историю и комментарии; после потери доступа —
404 на документ, `GET …/versions`, `GET …/comments`; документ в корзине
недоступен участнику пространства; предел участников; участник только
документа получает `space: null`. Реестр комнат (`collaboration-room-registry.test.ts`
или `collaboration.test.ts`): перенос наружу закрывает соединение 4403,
понижение роли пространства — 4000, владелец не закрывается.
Замер: `pnpm --filter @driftless/backend bench:spaces` на тестовой базе;
вывод и код выхода записаны в тикет; скрипт удаляет только своих
пользователей.

## Критерии приёмки

- [x] Все существующие тесты доступа (`documents.test.ts`,
      `document-sharing.test.ts`, `document-comments.test.ts`,
      `document-versions` тесты) проходят без правки их ожиданий.
  - evidence: review pass · PR #140 · - - · 9eb2d5e46ba58cae996f41a98e24ca36721323ab
  - evidence: review pass · PR #140 · - - · 9eb2d5e46ba58cae996f41a98e24ca36721323ab
- [x] Участник пространства открывает каждый документ в нём с ролью
      пространства, включая перенесённый после входа.
  - evidence: review pass · PR #140 · - - · 9eb2d5e46ba58cae996f41a98e24ca36721323ab
- [x] Потеря доступа через пространство закрывает открытые соединения
      и даёт 404 на документ, историю и комментарии.
  - evidence: review pass · PR #140 · - - · 9eb2d5e46ba58cae996f41a98e24ca36721323ab
- [x] Email участников пространства видит только его владелец.
  - evidence: review pass · PR #140 · - - · 9eb2d5e46ba58cae996f41a98e24ca36721323ab
- [x] `bench:spaces` записан в тикет: время входа участника и переноса 50
      документов (2000 документов, 50 участников), число строк и задержка
      одновременной записи комнаты; предел документов подтверждён или
      изменён (константа и `CLAUDE.md`), расхождение с ADR вынесено
      владельцу.
  - evidence: review pass · PR #140 · - - · 9eb2d5e46ba58cae996f41a98e24ca36721323ab
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test` — коды выхода 0 записаны.
  - evidence: review pass · PR #140 · - - · 9eb2d5e46ba58cae996f41a98e24ca36721323ab
- [x] `CLAUDE.md` описывает две роли и пересчёт.
  - evidence: review pass · PR #140 · - - · 9eb2d5e46ba58cae996f41a98e24ca36721323ab

## Результат

Сделано: миграция `0016` (`space_members`, `space_share_links`, `direct_role` и
`space_role` в `document_members` с четырьмя check-ограничениями), один
пересчёт (`SpaceAccessRepository.recompute` / `SpaceAccessService`), вызовы
слушателя после коммита, маршруты владельца и `POST /space-links/:token/join`,
`GET /spaces` с пространствами участника (`access`, `owner.fullName`), `space`
для участника пространства и фильтр `?space=` для него, предел участников
(`member-limit`), `bench:spaces`, раздел в `CLAUDE.md`. Долг ревью тикета 02
закрыт: перенос блокирует `FOR UPDATE` все затронутые пространства (цель и
источники) в порядке `id`, до документов; тесты гонок — параллельные переносы
в пространство с одним свободным местом, переносы в противоположные стороны
(без взаимной блокировки), перенос в папку против удаления папки, перенос
против входа участника (`space-access.test.ts`).

Замер (`pnpm --filter @driftless/backend bench:spaces`, база `driftless_test`,
exit code 0; 2000 документов, 50 участников):

    space 0b5b11d7-263d-4f7e-af27-4d26f3cb078d: 1950 documents + 50 to move, 49 members with rows (95550 document_members rows); filling them took 2124 ms in all
    move of 50 documents into the space (49 members, 2450 rows): median 63.9 ms, p95 69.9 ms, max 69.9 ms (n=20)
    move of 50 documents out of the space: median 16.5 ms, p95 23.5 ms, max 23.5 ms (n=20)
    join of the 50th member to 2000 documents (2000 document_members rows written): median 49.2 ms, p95 58.2 ms, max 58.2 ms (n=20)
    removal of that member: median 17.6 ms, p95 20.0 ms, max 20.0 ms (n=20)
    rows in the space now: 98000 (join leaves the member out here)
    room write alone: median 0.6 ms, p95 1.1 ms, max 3.5 ms (n=200)
    room write while the join/removal recompute runs (20 rounds, 50 ms each): median 0.7 ms, p95 1.7 ms, max 4.2 ms (n=1641)
    first write of an opened room alone: median 1.3 ms, p95 2.9 ms, max 2.9 ms (n=20)
    first write of an opened room (FOR UPDATE) started 15 ms into a join: median 31.6 ms, p95 34.9 ms, max 34.9 ms (n=20)
    1950 calls of the room registry's onRoleChanged: 3.5 ms
    GET /documents?space= as the owner: median 9.6 ms, p95 18.2 ms, max 18.2 ms (n=20)
    GET /documents?space= as a member: median 39.3 ms, p95 47.2 ms, max 47.2 ms (n=20)
    plan of the member's page (EXPLAIN): Limit  (cost=320.86..320.92 rows=24 width=24)
        ->  Sort  (cost=320.86..326.98 rows=2450 width=24)
              Sort Key: d.updated_at DESC, d.id DESC
              ->  Hash Left Join  (cost=8.43..252.44 rows=2450 width=24)
                    Hash Cond: (d.id = dm.document_id)
                    Filter: ((d.owner_id = 'efdb1063-05c3-4b59-b238-e1541b361bc1'::uuid) OR (dm.user_id IS NOT NULL))
                    ->  Seq Scan on documents d  (cost=0.00..237.56 rows=2450 width=40)
                          Filter: ((archived_at IS NULL) AND (trashed_at IS NULL) AND (space_id = '0b5b11d7-263d-4f7e-af27-4d26f3cb078d'::uuid))
                    ->  Hash  (cost=8.42..8.42 rows=1 width=32)
                          ->  Index Scan using document_members_user_id_index on document_members dm  (cost=0.41..8.42 rows=1 width=32)
                                Index Cond: (user_id = 'efdb1063-05c3-4b59-b238-e1541b361bc1'::uuid)
    B=0

Выводы: вход 50-го участника — 2000 строк за 49 мс (медиана), перенос 50
документов при 49 участниках — 2450 строк за 64 мс туда и 17 мс обратно;
обычная запись комнаты 0,6 мс одна и 0,7 мс (p95 1,7) во время пересчёта —
замок `FOR KEY SHARE` её не задерживает; первая запись открытой комнаты
(`ensureBaseline`, `FOR UPDATE`) ждёт пересчёта: 32 мс против 1,3 мс; 1950
вызовов `onRoleChanged` реестра — 4 мс. Числа не противоречат ADR:
`SpaceRule.DOCUMENTS_MAX` остаётся 2000, пересчёт не делится на партии.
Замер нашёл другое: `ANALYZE` нужен только для чистоты стенда, но до него
план читал всю `document_members` при пересчёте по списку id (775 мс на
перенос); теперь для списка id фильтр идёт по первичному ключу
`document_members`, а не через `documents`.

Решено без владельца — подтвердить:
- Имя второго check-ограничения — `document_members_role_valid_sources`, а не
  «…is_higher»: PostgreSQL проверяет ограничения по имени, и роль вне двух
  значений по-прежнему отклоняет `document_members_role_valid` (тест
  миграции 0005 не менялся по смыслу).
- Существующие тесты, вставлявшие в `document_members` только `role`
  (`collaboration*.test.ts`, `documents.test.ts`, `spaces.test.ts`,
  `document-sharing.test.ts`), получили `direct_role` в подготовке данных;
  ожидания не менялись.
- `SpaceDto` получил обязательные `access` и `owner: { fullName }` (ADR,
  «Что видит кто»); фикстуры `SpaceDto` в тестах frontend и shared дополнены
  (кода frontend это не меняет; ответ списка участника на экране — тикет 05).
- Перенос читает пространства документов без блокировки, чтобы выбрать, что
  блокировать, и после блокировки документов перепроверяет; при расхождении
  транзакция начинается заново (3 попытки).
- Вход с той же ролью, что уже у участника, ничего не пишет и никого не
  зовёт.
- Для `GET /documents/:id/sharing` владельца участник только пространства
  показан в списке как обычный (пометка «из пространства» из таблицы ADR
  не добавлена: она требует новых полей в ответе, который существующие тесты
  сверяют целиком; вынесено в тикет 05).
- Столбец создания участника — `created_at`, как в ADR, а не `joined_at`.

Проверка: `pnpm lint` 0, `pnpm typecheck` 0, `pnpm test` 0, gate fast 0.

Проверка (verify-03, PR #140, голова 9eb2d5e): VERIFIED. Миграция 0016
(правлена руками после генерации) применена проверяющим к пустой базе со
старыми строками участников (только `role`): `direct_role = role`,
`space_role` пуст, все check-ограничения держатся. `bench:spaces`
воспроизведён (вход 50,9 мс, перенос 65,8 мс, запись комнаты во время
пересчёта 0,8 мс) — предел 2000 остаётся. Мутанты правила «строка с прямой
ролью остаётся» и сохранения `history_floor` краснят тесты.

Долг (в тикет 05): мутант правила «действует большая» в `on conflict`
пересчёта (`space-access.repository.ts`, около строки 99) не краснит ни одного
теста — нужен тест участника с прямой ролью editor, которому роль
пространства viewer приходит или меняется. Сейчас check-ограничение
`document_members_role_valid_sources` упало бы ошибкой, а не записало
неверную роль. До тикета 05 участник пространства видит меню владельца в
боковой панели (сервер отвечает 403); отметка «из пространства» в списке
доступа документа — тоже 05.

gate: VERIFIED — PR #140, merge-коммит `3df4cbc`.
