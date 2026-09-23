# 04 — Sign-in, sign-out и проверка сессии на backend

Type: task
Status: done — 2026-09-23, PR #9
Blocked by: 03
Source: [ADR-0005](../../../docs/adr/0005-postgres-drizzle-and-db-sessions.md)

## Срез работ

1. SIGN_IN: найти пользователя, `verify` пароля, создать сессию. Неизвестный email и
   неверный пароль — одинаковый 401 с одним сообщением. Backend отвечает
   `AuthSessionResponseDto`; `user-sign-in.action.ts` сопоставляет его с клиентским
   `UserSignInResponseDto`, как sign-up в тикете 03.
2. Hono middleware проверки сессии: читает `Authorization: Bearer <token>`, ищет
   действующую сессию по hash, кладёт пользователя в context; нет или истекла — 401.
3. `POST /auth/sign-out` (под middleware) удаляет текущую сессию.
   `GET /auth/me` (под middleware) возвращает пользователя. Пути — в `AuthApiPath`.

## Тесты

- sign-in: верные данные — 200 и новая сессия; неверный пароль и неизвестный email дают
  одинаковые ответы.
- `/auth/me` с действующим токеном — 200, с истёкшим, отозванным или без токена — 401.
- после sign-out тот же токен на `/auth/me` — 401.
