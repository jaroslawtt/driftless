# 03 — Endpoint sign-up на настоящей базе и таблица sessions

Type: task
Status: done — 2026-09-23, PR #8
Blocked by: 02
Source: [ADR-0005](../../../docs/adr/0005-postgres-drizzle-and-db-sessions.md)

## Срез работ

1. Таблица `sessions` (`id`, `user_id` → users с каскадным удалением, `token_hash`
   уникальный, `expires_at`, `created_at`) и миграция.
2. `backend/src/libs/packages/token/` — генерация токена (32 случайных байта) и SHA-256
   hash. В базу попадает только hash.
3. `packages/sessions/` (model, entity, repository, service: `create`, `findValid`,
   `revoke`).
4. `packages/auth/auth.service.ts`; `auth.controller.ts` для SIGN_UP зовёт сервис вместо
   заглушки: хеширует пароль, создаёт пользователя и сессию. Занятый email — 409 с
   сообщением из `shared`.
5. `shared`: новый DTO ответа backend `AuthSessionResponseDto` — `user` (`id`, `email`,
   `fullName`) и `session` (`token`, `expiresAt`). Клиентский `UserSignUpResponseDto`
   (`{ message, email }`) не меняется: `user-sign-up.action.ts` сейчас отдаёт клиенту
   весь ответ backend, поэтому в этом тикете он начинает сопоставлять ответ с клиентским
   DTO, и токен в браузер не попадает. Формы не трогаются. Сообщение для 409 — в `UserValidationMessage` или
   рядом, тест `users.test.ts` обновить.

## Тесты

- `POST /auth/sign-up` через `app.request()`: 200 и строка в users и sessions; повтор с
  тем же email в другом регистре — 409; невалидное тело — 422.
- в `sessions.token_hash` не лежит токен из ответа в открытом виде.
- `userSignUpAction` (vitest, `frontend`): возвращаемое значение не содержит токена.
