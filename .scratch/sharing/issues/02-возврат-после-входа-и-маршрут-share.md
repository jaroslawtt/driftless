# 02 — Возврат после входа (`next`) и маршрут `/share/[token]`

Type: task
Status: done — 2026-09-28, PR #21
Blocked by: 01
Source: [ADR-0008](../../../docs/adr/0008-document-sharing-by-link.md)

## Суть

Ссылка `/share/<token>` работает в браузере: вошедший пользователь становится
участником и попадает в документ; невошедший проходит вход или регистрацию и
возвращается по той же ссылке. Параметр `next` — первый параметр возврата в
приложении, и он не должен становиться open redirect.

## Срез работ

1. Проверка `next` — одна helper-функция в `frontend/src/libs/helpers/` (например
   `get-safe-next-path.helper.ts`): принимает `unknown`, возвращает путь, только если это
   строка, начинается с `/`, не начинается с `//` и `/\`, не содержит управляющих
   символов; иначе `null`. Все места ниже используют только её.
2. Proxy добавляет `next`: `frontend/src/libs/helpers/get-access-redirect.helper.ts`
   для маршрута `SIGNED_IN` без сессии возвращает `/sign-in?next=<pathname+search>`
   (сейчас тип ответа — `ValueOf<typeof AppRoute>`, он расширяется до строки пути);
   `frontend/src/proxy.ts` передаёт и `search`. `/` без сессии — без `next` (некуда
   возвращаться).
3. Вход и регистрация уважают `next`:
   - страницы `app/(auth)/sign-in` и `app/(auth)/sign-up` читают `next` из
     `searchParams` и передают формам;
   - переход после успеха сейчас в формах, не в action:
     `frontend/src/_pages/(auth)/libs/components/sign-in-form/sign-in-form.tsx:59` и
     `sign-up-form/sign-up-form.tsx:69` (`router.replace(AppRoute.ROOT)`) — туда идёт
     проверенный `next`, иначе `/`;
   - если action решает, куда идти (`frontend/src/packages/users/libs/actions/
     user-sign-in.action.ts`, `user-sign-up.action.ts`), проверка повторяется на
     сервере — значение из формы не доверенное;
   - ссылки «Sign up» / «Sign in» между двумя экранами переносят `next`.
4. Маршрут `/share/[token]`: `AppRoute.SHARE = "/share/:token"` и запись
   `RouteAccess.SIGNED_IN` в `APP_ROUTE_ACCESS`
   (`frontend/src/libs/enums/app-route.enum.ts:30`). Страница (server component) вызывает
   `POST /share-links/:token/join` через `requestApiWithSession`, проверяет ответ
   shared-схемой и делает `redirect` на `/documents/<documentId>`. 404 → страница «This
   link no longer works» с кнопкой к `/`. Другие ошибки — существующая `app/error.tsx`.
   API-функция — в `frontend/src/packages/documents/api/` рядом с `getDocuments`.
   `join` меняет данные, поэтому GET-рендер страницы вызывает его только на сервере и
   не кешируется (`cache()` не нужен).
5. Потерянный `next` при протухшей сессии: `requestApiWithSession` и
   `closeRejectedSession` (`frontend/src/libs/packages/session/session.package.ts:107,
   :113, :150, :160`) ведут на `/sign-in` без `next`. Для `/share/<token>` с протухшим
   cookie ссылка потеряется. Решение: `requestApiWithSession` принимает текущий путь
   (`next`), редиректит на `/session-expired?next=<путь>`, а handler передаёт тот же
   проверенный `next` дальше на `/sign-in?next=`. Тест: протухший cookie на
   `/share/<token>` после входа возвращает на ту же ссылку.
6. `CLAUDE.md`: `next`, `/share/[token]` — в том же изменении.

## Тесты (vitest)

- helper: `/documents/1`, `/share/abc?x=1` — принимаются; `//evil.com`, `/\evil.com`,
  `https://evil.com`, `javascript:alert(1)`, `""`, не строка, путь с `\n` — `null`;
- `getAccessRedirect`: `/share/abc` без сессии → `/sign-in?next=%2Fshare%2Fabc`; `/`
  без сессии → `/sign-in`; вошедший на `/sign-in?next=…` → `/`;
- формы: после успеха переход на проверенный `next`, на `/` при опасном `next`;
- страница `/share/[token]`: успех → `redirect` на документ; 404 → «link no longer
  works»; 401 → `/session-expired` (через `requestApiWithSession`).

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Руками: выйти, открыть `/share/<token>`, войти — оказаться в документе; то же через
  регистрацию нового пользователя.
- `/sign-in?next=//evil.com` после входа ведёт на `/`.

## Решения

Уточняет решение 3 ADR-0008 («открытие ссылки делает пользователя участником»); сам ADR
не меняется. Принято на ревью PR #21.

- **Присоединение на GET — только для запроса не с чужого сайта.** Cookie сессии
  `SameSite=Lax` уходит и на переход верхнего уровня с чужого сайта. Если бы страница
  `/share/<token>` присоединяла на любом GET, любой сайт мог бы сделать вошедшего
  посетителя участником документа злоумышленника, и тот увидел бы email посетителя и
  `joinedAt` в списке участников (cross-site request forgery).
- Страница читает заголовок `Sec-Fetch-Site` (`headers()`). `same-origin` (навигация
  роутера, в том числе `router.replace` после входа) и `none` (URL вставлен руками,
  закладка) — присоединение сразу, как раньше.
- `cross-site`, `same-site` и отсутствие заголовка — промежуточная страница «You've been
  invited to a document» без названия документа (до присоединения его не прочитать) и
  кнопка «Open document». Кнопка отправляет форму в server action `shareLinkJoinAction`:
  он присоединяет через `requestApiWithSession` (401 → `/session-expired?next=/share/<token>`)
  и делает redirect в документ; 404 показывает ту же «This link no longer works».
- Защита action — встроенная проверка Next (Origin против Host для server actions),
  собственного токена нет. Токен ссылки привязан к action на сервере (`.bind`), но
  привязанные аргументы проходят через браузер, поэтому action проверяет форму токена
  (43 символа base64url) до запроса.
- Страница мёртвой ссылки отвечает 200, не 404: она только сообщает, а при 256-битных
  токенах код ответа ничего не даёт перебору.
- `next` не добавляется только для голого `/`; корень со строкой запроса (`/?view=table`)
  сохраняет `next`, чтобы вернуть на тот же вид.
