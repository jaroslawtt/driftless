# 02 — Таблица users, entity, repository и пакет encrypt

Type: task
Status: done — 2026-09-23, PR #7
Blocked by: 01
Source: [ADR-0005](../../../docs/adr/0005-postgres-drizzle-and-db-sessions.md)

## Срез работ

1. `backend/src/packages/users/` по architecture.md §4 и §8: `user.model.ts` (Drizzle:
   `id` uuid, `email`, `full_name`, `password_hash`, `created_at`, `updated_at`;
   уникальный индекс по `email`), `user.entity.ts`, `user.repository.ts`
   (`findByEmail`, `create`), `users.ts` — связка.
2. Первая миграция, сгенерированная `drizzle-kit` и закоммиченная.
3. Generic-интерфейсы `IRepository`, `IEntity` в `backend/src/libs/interfaces/`.
4. `backend/src/libs/packages/encrypt/` — `hash` и `verify` поверх `Bun.password`
   (argon2id).
5. Email нормализуется (trim, нижний регистр) в одном месте — в repository или entity, не
   в каждом вызывающем.

## Тесты (`bun test`, тестовая база)

- repository: создать и найти по email в другом регистре; второй `create` с тем же email
  падает на уникальности.
- entity: `toObject()` не содержит `passwordHash`; hash доступен service отдельно
  (например, через `toNewObject()`), иначе sign-in в тикете 04 не сможет проверить пароль.
- encrypt: `verify` верного пароля — true, чужого — false.
