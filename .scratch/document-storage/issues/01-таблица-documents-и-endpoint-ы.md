# 01 — Таблица documents и endpoint'ы создания, чтения и обновления

Type: task
Status: done — 2026-09-24, PR #16
Blocked by: none
Source: [ADR-0007](../../../docs/adr/0007-document-storage-json-and-optimistic-version.md)

## Суть

Backend учится хранить документы: создать, прочитать, обновить с проверкой версии.
Frontend в этом тикете не трогается.

## Срез работ

1. `backend/src/packages/documents/` по `.claude/architecture.md` §4 и §8: model, entity,
   repository, service, controller, `documents.ts`. Таблица `documents`: `id` uuid,
   `owner_id` → users (каскадное удаление), `title` text, `content` jsonb, `version`
   integer (с 1), `created_at`, `updated_at`; индекс `(owner_id, updated_at desc)` под
   будущие списки. Миграция 0002 через `db:generate`. Модель импортирует
   `../users/user.model` напрямую (drizzle-kit исполняет модели в Node).
2. `shared/src/packages/documents/`: `DocumentsApiPath`, DTO, Zod-схемы. Схема
   содержимого — JSON Tiptap: только узлы и метки, включённые в редакторе (doc, heading
   1–3, paragraph, text, bulletList, listItem, taskList, taskItem, blockquote, hardBreak;
   метки bold, italic, underline, link), ограничение глубины, предел 1 МБ.
   `getLinkHref` переезжает из frontend в `shared` (frontend импортирует оттуда).
3. Endpoint'ы под session plugin (`Authorization: Bearer`):
   - `POST /documents` { title, content } → 201 { id, title, content, version: 1, createdAt,
     updatedAt };
   - `GET /documents/:id` → 200 документ; чужой или несуществующий — 404 с одним и тем же
     телом;
   - `PATCH /documents/:id` { title, content, version } → 200 с `version + 1`; версия не
     совпала — 409 с текущей версией в теле; обновление одним запросом
     `UPDATE … WHERE id AND owner_id AND version = $v` — без гонки чтение/запись.
4. Перед записью: схема (422 на невалидное), нормализация каждого `href` через
   `getLinkHref` (не прошедший — метка ссылки удаляется), атрибуты ссылки кроме `href`
   отбрасываются. `title` сервер берёт из первого заголовка содержимого, если он есть,
   иначе из тела запроса; пустой — «Untitled».
5. Ошибки — доменные (`DocumentNotFoundError`, `DocumentVersionConflictError`),
   в HttpError их переводит controller (соглашение из тикетов registration).

## Тесты (`bun test`, тестовая база, уборка по id)

- создание, чтение своим, 404 для чужого и несуществующего (одинаковое тело);
- обновление: 200 и рост версии; устаревшая версия — 409, запись не изменилась;
- два параллельных PATCH с одной версией: ровно один 200, второй 409;
- 422 на неизвестный тип узла, на превышение размера;
- `java&#x09;script:`, `data:`, `javascript:` в `href` — метка ссылки удалена в
  сохранённом JSON; `class`/`target`/`rel` не сохраняются;
- без токена — 401.
