# 01 — ADR: уведомления, канал доставки, упоминания (docs)

Type: task
Status: open 2026-11-16T00:00Z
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

- Новый: `docs/adr/00NN-notifications.md` (номер при постановке).
- Образцы: `docs/adr/0019-document-comments.md`, `docs/adr/0020-document-spaces.md`, `docs/adr/0008-*.md` (доступ), `docs/adr/0017-document-version-history.md`.
- Проверить по коду: `backend/src/packages/document-comments/libs/interfaces/document-comment-listener.interface.ts`, `backend/src/packages/document-sharing/libs/interfaces/document-access-listener.interface.ts`, `backend/src/packages/spaces/space-access.service.ts`.
- `.scratch/notifications/spec.md`.

## Тесты

Кода нет. Проверка: все ссылки на файлы и интерфейсы в ADR существуют; ADR не противоречит ADR-0008, 0011, 0014, 0017, 0019, 0020.

## Критерии приёмки

- [ ] ADR решает каждую из шести развилок спеки и называет принятый вариант и отвергнутые.
- [ ] Указаны имена столбцов, индексов, маршрутов и кодов отказа, достаточные для тикетов 02, 03, 04.
- [ ] Сказано, что почта вне эпика и её строит `account` после подтверждения email.
- [ ] Номер ADR взят свободный, в `spec.md` проставлена ссылка.
