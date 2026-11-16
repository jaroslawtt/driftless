# 01 — ADR: уведомления, канал доставки, упоминания (docs)

Type: task
Status: done 2026-11-16T13:33Z
PR: #147
Branch: notifications/01
Blocked by: —
Source: запрос владельца 2026-11-16; ../spec.md

## Суть

Записать решения эпика в ADR, чтобы тикеты 02–07 не спорили о развилках. Номер — при постановке в волну (следующий свободный; 0016 зарезервирован за offline-first; сейчас наибольший занятый — 0020). Образец формы — `docs/adr/0020-document-spaces.md` и `docs/adr/0019-document-comments.md`.

## Срез работ

1. Решение 1: канал доставки (опрос, SSE, вебсокет пользователя), частота опроса, поведение на скрытой вкладке и без сети.
2. Решение 2: производители (слушатели после коммита против outbox), список интерфейсов слушателей: `IDocumentCommentListener` (расширить событием создания комментария), `IDocumentAccessListener` (или новый слушатель выдачи доступа), слушатель пространства, слушатель восстановления.
3. Решение 3: упоминания в комментариях (таблица `document_comment_mentions`, диапазоны в code points, пределы), упоминания в тексте документа вне эпика с обоснованием.
4. Решение 4: кто адресат каждого типа, слияние ответов, адресаты `document-restored`, кандидаты для `mentionable` и что они видят.
5. Решение 5: точные столбцы `notifications` (`id`, `user_id`, `type`, `document_id`/`space_id`, `actor_id`, `thread_id`, `count`, `created_at`, `last_at`, `read_at`) и `notification_preferences`, индексы, `ON DELETE CASCADE`.
6. Решение 6: приватность (перепроверка доступа при чтении списка и счётчика, название при чтении и текст комментария), пределы и сроки хранения, сборщик.
7. Решение 7: интерфейсы выдачи доступа (`IAccessGrantListener` в `document-sharing` и `spaces`, прежняя роль, почему не `onRoleChanged`; вызовы `announce` в `space.service.ts` не ведут в `document-access`) и почему почта вне эпика (неподтверждённые адреса; её строит `account`).
8. Перечень кодов отказа и маршрутов (`/notifications`, `/documents/:id/mentionable`).
9. Обновить `.scratch/notifications/spec.md` («Решения до реализации» → принятое) и `CLAUDE.md` не менять (код ещё не написан).

## Где в коде

- Новый: `docs/adr/0021-document-notifications.md`.
- Образцы: `docs/adr/0019-document-comments.md`, `docs/adr/0020-document-spaces.md`, `docs/adr/0008-*.md` (доступ), `docs/adr/0017-document-version-history.md`.
- Проверить по коду: `backend/src/packages/document-comments/libs/interfaces/document-comment-listener.interface.ts`, `backend/src/packages/document-sharing/libs/interfaces/document-access-listener.interface.ts`, `backend/src/packages/spaces/space-access.service.ts`.
- `.scratch/notifications/spec.md`.

## Тесты

Кода нет. Проверка: все ссылки на файлы и интерфейсы в ADR существуют; ADR не противоречит ADR-0008, 0011, 0014, 0017, 0019, 0020.

## Критерии приёмки

- [x] ADR решает каждую из шести развилок спеки и называет принятый вариант и отвергнутые.
  - evidence: review pass · PR #147 · - - · 4a898e21441add9fafb0fcdd6f82c8c1d2644f35
- [x] Указаны имена столбцов, индексов, маршрутов и кодов отказа, достаточные для тикетов 02, 03, 04.
  - evidence: review pass · PR #147 · - - · 4a898e21441add9fafb0fcdd6f82c8c1d2644f35
- [x] Сказано, что почта вне эпика и её строит `account` после подтверждения email.
  - evidence: review pass · PR #147 · - - · 4a898e21441add9fafb0fcdd6f82c8c1d2644f35
- [x] Номер ADR взят свободный, в `spec.md` проставлена ссылка.
  - evidence: review pass · PR #147 · - - · 4a898e21441add9fafb0fcdd6f82c8c1d2644f35

## Результат

ADR-0021 `docs/adr/0021-document-notifications.md`. Каждое утверждение о текущем
коде в разделе «Сверка с кодом» сверено с файлом и строкой на `66454b5`. Кода и
миграции нет; `CLAUDE.md` не менялся (код ещё не написан).

Для тикетов 02–04 ADR вводит имена, которых нет в их текстах; тикеты приводятся
к ADR при постановке в волну:

- тикет 03, срез 1: интерфейсы `IDocumentAccessGrantListener` и
  `ISpaceAccessGrantListener` (не `IAccessGrantListener` дважды); `previousRole`
  — действующая роль, `join` берёт её из `RETURNING old.role` PostgreSQL 18 и
  `owner_id` из той же строки;
- тикет 03, срез 2: событие записи комментария — отдельный
  `IDocumentCommentWriteListener.onCommentWritten({ documentId, threadId,
commentId, authorId, kind, addedMentionIds })`, а не `onCommentCreated` в
  `IDocumentCommentListener` (слот занят реестром комнат); `insertComment`
  возвращает id;
- тикет 03, срез 3: слушатель восстановления зовётся после выхода из
  `restoreCoordinator.exclusive`, только когда вызов сам произвёл замену;
- тикет 04: столбцы `range_start` и `range_end`; код `invalid-mention` — 422 в
  отдельном перечне `DocumentCommentUnprocessableCode`, не в
  `DocumentCommentErrorCode` (все его значения контроллер отдаёт как 409);
- тикет 02: столбцы `comment_id` и `role`, два частичных уникальных индекса
  (слияние ответов, идемпотентность `mention`), порядок списка по `last_at`,
  `unreadCount` в списке, ограничители 60, 30 и (в пакете комментариев) 120 запросов в минуту с 429 и `Retry-After`;
- тикет 05: опрос — route handler Next с `requestApiWithSessionOrUnauthorized`, не серверное действие; склейка в 5 с, 429, 401 останавливает таймер и ведёт на `/session-expired`.

После проверки (раунд 1) тикеты 02–05 приведены к ADR в «Срезе работ», «Где в коде», «Тестах» и «Критериях приёмки».

Решено без владельца (спека молчала; подтвердить, список повторён в ADR):

1. Имена интерфейсов выдачи доступа: `IDocumentAccessGrantListener`,
   `ISpaceAccessGrantListener`.
2. Событие записи комментария — новый интерфейс с видом `thread | reply | edit`.
3. Прежняя роль — действующая (`document_members.role`), из `RETURNING old.role`.
4. `document-access` и `space-access` идут получившему доступ, и при входе по
   ссылке тоже; `actor` — владелец.
5. Trash скрывает уведомление и владельцу.
6. `comment-reply` получают только авторы остальных комментариев треда; владелец, не писавший в нём, ничего не получает.
7. Упоминание себя разрешено и молчит; текст диапазона не сверяется с именем;
   снятое правкой упоминание старое уведомление не отзывает; `mentions`
   необязательно.
8. Столбцы `range_start` и `range_end`, `comment_id`, `role`; частичные
   уникальные индексы.
9. Порядок списка по `last_at`, `unreadCount` в списке, счёт строк, не `count`.
10. `read-all` отмечает и скрытые строки; отметка скрытой строки — 404.
11. 30 дней от `read_at`, 90 дней от `last_at`; предел 500 вытесняет под
    блокировками адресатов, взятыми по возрастанию ключа.
12. Отключённый тип не скрывает созданное; форма API настроек.
13. Ограничители 60 чтений, 30 записей, 120 `mentionable` в минуту; не чаще
    одного чтения опроса в 5 с.
14. `mentionable`: начало любого слова имени, пустой `q` допустим.
15. Слушатели зовутся после коммита без `await` (ошибка логируется), тесты ждут
    `settled()`; restore — одной транзакцией на всех редакторов.
16. Опрос — route handler Next (не проверено в репозитории: серверные действия
    Next по документации идут по одному).
17. Перенос документа в пространство, resolve/reopen, правка и удаление
    комментария уведомлений не дают.
18. Номер ADR — 0021.
19. `mention` вытесняет `comment-reply` только у упомянутого, который `mention`
    получил; с отключённым `mention` и включённым `comment-reply` он получает
    `comment-reply`.
20. Многоадресатная запись — одна транзакция с блокировками адресатов по
    возрастанию ключа; дренажа слушателей при SIGTERM нет.

Проверено на реальной базе: `insert … on conflict do update … returning
old.role` на PostgreSQL 18.6 (`driftless_test`, временная таблица, откат)
возвращает старую роль для существующей строки и `NULL` для вставленной.

gate: `[gate] green (fast): lint typecheck test`, EXIT=0 (docs-only ветка, PR без CI).

gate: VERIFIED — PR #147, merge-коммит ea346b9 (проверка verify-01, второй круг; первый круг REJECTED: 2 med, 6 low, исправлены в 4a898e2).
