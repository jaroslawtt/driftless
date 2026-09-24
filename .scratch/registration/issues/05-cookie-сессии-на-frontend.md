# 05 — Cookie сессии на frontend, выход и защита маршрутов

Type: task
Status: done — 2026-09-24, PR #10
Blocked by: 04
Source: [ADR-0005](../../../docs/adr/0005-postgres-drizzle-and-db-sessions.md)

## Срез работ

1. Helper в `frontend/src/libs/packages/` — единственное место, которое читает, ставит и
   удаляет cookie `session` (httpOnly, `Secure` вне development, `SameSite=Lax`,
   `expires` из ответа backend) и подставляет `Authorization` в `requestApi`. Сейчас
   `requestApi` умеет только POST с JSON-телом — расширить: method, headers, запрос без
   тела (для `GET /auth/me`), ответ без тела — `POST /auth/sign-out` отвечает 204, и
   на нём `response.json()` не вызывается.
2. `user-sign-up.action.ts` и `user-sign-in.action.ts` ставят cookie через helper и
   возвращают клиенту данные без токена. 409 и 401 показываются в форме.
3. Действие sign-out: зовёт `/auth/sign-out`, удаляет cookie.
4. После успешных sign-up и sign-in — redirect на `/`. Главная `/` (сейчас заглушка
   create-next-app) становится первой закрытой страницей: показывает пользователя из
   `GET /auth/me` и кнопку выхода. Пользователь с cookie не видит sign-in и sign-up
   (redirect), без cookie не видит `/`. Список URL и признак «закрытый» — в одном
   `AppRoute`.
5. 401 от backend при запросе с cookie (сессию отозвали на другом устройстве или она
   истекла) — helper удаляет cookie и делает redirect на `/sign-in`.
6. `.claude/architecture.md`: раздел про токены переписать под одну cookie `session`
   со ссылкой на ADR-0005.

## Тесты

- server actions (vitest, `frontend`): при успехе ставят cookie с нужными флагами, токен
  не попадает в возвращаемое значение; при 409 и 401 cookie не ставится.
- `/` с отозванной сессией: cookie удалена, redirect на `/sign-in`.
- ручная проверка в браузере: регистрация → главная; повторный заход на `/sign-in` →
  редирект; выход → cookie нет.
