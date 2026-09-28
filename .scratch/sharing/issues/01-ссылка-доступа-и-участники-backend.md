# 01 — Ссылка доступа и участники документа (backend)

Type: task
Status: done — 2026-09-28, PR #20
Blocked by: none
Source: [ADR-0008](../../../docs/adr/0008-document-sharing-by-link.md)

## Суть

Backend учится давать доступ к документу по ссылке: хранить ссылку и участников,
пускать участников к документу по их роли, отдавать владельцу управление ссылкой и
участниками, отдавать пользователю список документов, которыми с ним поделились.
Frontend в этом тикете не трогается.

## Срез работ

1. Модели и миграция 0005 (следующая после `backend/drizzle/0004_moaning_morgan_stark.sql`,
   только через `pnpm --filter @driftless/backend db:generate`):
   - `document_share_links`: `document_id` uuid PK, FK → `documents.id` `ON DELETE
     CASCADE`; `token` text, уникальный индекс; `role` (`viewer` | `editor`);
     `created_at`.
   - `document_members`: `document_id` FK → `documents.id` `ON DELETE CASCADE`,
     `user_id` FK → `users.id` `ON DELETE CASCADE`, `role` (`viewer` | `editor`),
     `created_at`; PK `(document_id, user_id)`; индекс `(user_id)` под `scope=shared`.
   - Модели лежат рядом с `backend/src/packages/documents/document.model.ts` (или в новом
     пакете `backend/src/packages/document-sharing/`, по `.claude/architecture.md` §4) и
     импортируют `../documents/document.model` и `../users/user.model` напрямую:
     drizzle-kit исполняет модели в Node, баррели читают `Bun.env`.
   - Роль — `as const`-список в `shared` (не `enum`), в базе — `text` с `check` или
     pg enum; решить и записать в «Решения».
2. Контракты в `shared/src/packages/documents/` (или новый `shared/src/packages/sharing/`
   с тем же устройством `libs/enums|types|validation-schemas`): `DocumentRole`
   (`viewer` | `editor`), `DocumentAccess` (`owner` | `editor` | `viewer`), пути
   (`DocumentsApiPath.$ID_SHARING`, `$ID_SHARE_LINK`, `$ID_SHARE_LINK_REGENERATE`,
   `$ID_MEMBERS_$USER_ID`; новый `ApiPath.SHARE_LINKS` в
   `shared/src/libs/enums/api-path.enum.ts`), DTO и Zod-схемы запросов и ответов для
   каждого endpoint ниже, `access` в `documentResponseValidationSchema`, `scope` в
   `documentListQueryValidationSchema`, элемент списка `scope=shared` с `owner` и
   `access`. Сообщения ошибок — в `DocumentErrorMessage`.
3. Доступ «владелец или участник» в `backend/src/packages/documents/`:
   - `document.repository.ts`: `findOwned` (:47, условие :54) → поиск документа с
     доступом пользователя, возвращающий и `access`; `findOwnedVersion` (:110, условие
     :117) → то же для различения 404/409; `updateIfVersion` (:128, условие `owner_id`
     на :148) → `owner_id = $user OR EXISTS (member с role = 'editor')`, всё ещё один
     `UPDATE`, без чтения перед записью.
   - `document.service.ts`: `find` (:141) и `update` (:151) принимают пользователя, а не
     владельца; viewer на `update` — доменная `DocumentForbiddenError`.
     `findAll` (:107) получает `scope`.
   - `document.controller.ts`: вызовы с `ownerId: context.get("user").id` (:98, :132,
     :142, :170) — передают пользователя; `DocumentForbiddenError` → `HttpError` 403.
   - `HttpCode.FORBIDDEN: 403` в `backend/src/libs/enums/http-code.enum.ts` (сейчас его
     нет).
   - `GET /documents/:id` отдаёт `access: "owner" | "editor" | "viewer"`.
   - `POST /documents` не меняется: создаёт владелец.
4. `GET /documents?scope=owned|shared` (по умолчанию `owned`; другое значение и повтор
   ключа — 422, как у `page`). `shared` — документы, где пользователь в
   `document_members`, тот же порядок `updated_at desc, id desc`, те же `page`,
   `pageSize`, `total` в одной read-only REPEATABLE READ транзакции; элемент добавляет
   `owner: { email }` и `access`. Без `content`, как сейчас.
5. Endpoint'ы только для владельца (все под `sessionPlugin`; без доступа — 404, участник
   — 403):
   - `GET /documents/:id/sharing` → `{ link: { token, role } | null, members: [{ userId,
     email, role, joinedAt }] }`, участники по `joinedAt`;
   - `PUT /documents/:id/share-link { role }` — создать ссылку или сменить роль, токен
     сохраняется; ответ `{ token, role }`;
   - `POST /documents/:id/share-link/regenerate` — новый токен, роль прежняя; нет
     ссылки — 404; ответ `{ token, role }`;
   - `DELETE /documents/:id/share-link` → 204;
   - `PATCH /documents/:id/members/:userId { role }` → участник; не участник — 404;
   - `DELETE /documents/:id/members/:userId` → 204.
6. `POST /share-links/:token/join` (новый controller, регистрация в
   `backend/src/libs/packages/server-application/server-application.ts` под
   `ApiPath.SHARE_LINKS`) → `{ documentId, access }`. Неизвестный или отключённый токен
   — 404. Не участник — вставка с ролью ссылки; участник — роль становится старшей из
   двух (`INSERT … ON CONFLICT DO UPDATE` с выбором старшей роли, одним запросом);
   владелец — без записи, `access: "owner"`.
7. Токен — `generate()` из `backend/src/libs/packages/token/`, в базу открыто (ADR-0008,
   решение 4). Токен не пишется в логи: `toSafeLogEntry` уже не несёт параметров
   запроса — проверить, что новый код не логирует его сам.
8. Ошибки — доменные в service (`DocumentNotFoundError`, новая `DocumentForbiddenError`,
   `ShareLinkNotFoundError`, `DocumentMemberNotFoundError`), в `HttpError` их переводит
   controller (соглашение из тикетов registration и document-storage).
9. `CLAUDE.md`: таблицы, endpoint'ы, `access`, `scope` — в том же изменении.

## Тесты (`bun test`, тестовая база, уборка по id)

- миграция: каскад — удаление документа удаляет ссылку и участников, удаление
  пользователя удаляет его участие;
- `GET /documents/:id`: владелец — `access: "owner"`, editor и viewer — свой `access`,
  посторонний — 404 с тем же телом, что у несуществующего id;
- `PATCH`: editor — 200 и рост версии; viewer — 403, запись не изменилась; посторонний
  — 404; владелец и editor с одной версией параллельно — ровно один 200, второй 409;
- `GET /documents?scope=shared`: только документы, где пользователь участник, с `owner`
  и `access`; `scope=owned` и без `scope` — как сегодня; `scope=other` — 422;
- `join`: новый участник получает роль ссылки; viewer по ссылке editor становится
  editor; editor по ссылке viewer остаётся editor; владелец — без записи; неизвестный
  токен — 404; после `DELETE share-link` и после `regenerate` старый токен — 404, а
  существующий участник по-прежнему открывает документ;
- owner-only endpoint'ы: владелец — успех; editor и viewer — 403; посторонний — 404;
  `PUT share-link` дважды с разной ролью — токен тот же; `regenerate` — токен другой;
- удалённый участник получает 404 на `GET /documents/:id`;
- без токена сессии — 401 на каждом новом endpoint.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Миграция 0005 сгенерирована `db:generate` и закоммичена вместе с `meta`.
- Ни один запрос к документу не читает и не пишет строку без проверки доступа.
