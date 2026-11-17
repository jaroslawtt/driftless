# 05 — Смена имени и email, разделы Profile и Email (fullstack)

Type: task
Status: done 2026-11-17T23:08Z
PR: #203
Branch: account/05
Blocked by: 04
Source: ../spec.md («Имя — копии и живые чтения», «Email — копии»; решение 7); принятый ADR тикета 01

## Суть

Имя и email сегодня не меняются: в `UserRepository` только `create`, `find`, `findByEmail`.
Тикет даёт смену имени и email в `/settings` (разделы Profile и Email).

Поведение и решения:

- **Имя.** Поле «Full name» по правилам регистрации: обрезка пробелов, от
  `FULL_NAME_MIN_LENGTH` = 2 до `FULL_NAME_MAX_LENGTH` = 100 символов, без управляющих символов
  (`hasControlCharacter`).
- **Где видно новое имя.** Живые чтения показывают его сразу: автор комментария, действующее
  лицо уведомления, владелец в списке документов и в `GET /spaces`, участники в диалогах Share.
  Копии: присутствие берёт имя из билета на момент выдачи
  (`backend/src/packages/collaboration/collaboration-ticket.controller.ts`), новое имя видно со
  следующего подключения; офлайн-снимок хранит `owner.fullName` до следующей записи снимка.
  Принудительно закрывать соединения ради имени не нужно.
- **Email.** Новый адрес и текущий пароль. Занятый адрес — 409 с тем же сообщением, что у
  регистрации (`UserValidationMessage.EMAIL_TAKEN`); адрес обрезается и приводится к нижнему
  регистру в репозитории, как сейчас. Ограничитель: 5 в 15 минут на пользователя, 429 с
  `Retry-After`.
- **Письмо** «The email of your Driftless account was changed» уходит в фоне **на прежний
  адрес**, новый адрес в нём замаскирован (`a***@example.com`). На новый адрес не пишется
  ничего: это было бы письмо на неподтверждённый адрес по действию другого человека (спека,
  решение 7; подтверждения email нет — решение владельца 3).
- Смена email **не завершает сеансы** (спека, решение 7).
- **Копии email в браузере**: `meta.lastUser` перезаписывает `refreshLastUser` при монтировании
  `UserMenu` для того же пользователя, так что новый email дойдёт сам; офлайн-снимок хранит
  `owner.email` до следующей записи.
- Тела `z.strictObject` до 4 KiB (413 до чтения), 422 на нарушение схемы; только своё.

## Где в коде

- `backend/src/packages/users/user.repository.ts` (смена имени и email; уникальный индекс
  `users_email_unique` в `user.model.ts` — источник 409 при гонке), `user.entity.ts`.
- Маршруты — в пакете по ADR тикета 01; `UserEmailTakenError` и его отображение в 409 —
  образец в `backend/src/packages/auth/auth.controller.ts`.
- Письмо — почтовый пакет тикета 02, через `notifyDetached`.
- `shared/src/packages/users/libs/validation-schemas/user-sign-up.validation-schema.ts` (правила
  имени и email переиспользуются), `shared/src/packages/users/libs/enums/`.
- `frontend/src/_pages/settings/` (тикет 04): разделы Profile (имя) и Email; серверные действия
  в `frontend/src/packages/users/libs/actions/`.
- `frontend/src/libs/components/user-menu/user-menu.tsx` и
  `frontend/src/libs/packages/local-copies/libs/packages/local-copy-store/local-copy-store.package.ts`
  (`refreshLastUser` — не меняется, проверяется тестом).
- `CLAUDE.md`: маршруты имени и email, письмо на прежний адрес.

## Тесты

Сначала падающие:

- Имя: границы 2 и 100 символов, пробелы по краям, управляющий символ — 422; новое имя сразу
  в списке документов другого участника, в авторе комментария и в действующем лице
  уведомления; в присутствии — со следующего билета.
- Email: неверный пароль — отказ без записи; занятый адрес (в том числе в другом регистре) —
  409 с `EMAIL_TAKEN`; успех не завершает сеансы; письмо ушло только на прежний адрес и несёт
  замаскированный новый, без имени; на новый адрес писем нет; шестая попытка за 15 минут — 429.
- Frontend: разделы Profile и Email, сообщение о занятом адресе, `meta.lastUser` после смены
  email обновляется на следующем монтировании `UserMenu`.

## Критерии приёмки

- [x] Новое имя видно в списках, комментариях и уведомлениях сразу, в присутствии — со
      следующего подключения.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/account` exit 0 · mac - · e1be09defa0f91e78865153b4f5acb7888a7bb90
- [x] Смена email требует пароль, занятый адрес — 409, прежний адрес получает письмо с
      замаскированным новым; на новый адрес ничего не уходит.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/account` exit 0 · mac - · e1be09defa0f91e78865153b4f5acb7888a7bb90
- [x] Смена email не завершает сеансы.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/account` exit 0 · mac - · e1be09defa0f91e78865153b4f5acb7888a7bb90
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные; `CLAUDE.md` описывает смену имени и
      email.
  - evidence: gate pass · `gate fast` exit 0 · mac - · e1be09defa0f91e78865153b4f5acb7888a7bb90

## Вне тикета

- Подтверждение нового email (решение владельца 3: его нет совсем).
- Аватар (тикеты 07 и 08).

## Результат

Реализовано (PR — в заголовке после закрытия). Миграции нет.

- **API** (`backend/src/packages/account/`, `/account`, всё за `sessionPlugin`, тела
  `z.strictObject` до 4 KiB, 413 до чтения): `PATCH /profile { fullName }` → 200
  `{ user: { id, email, fullName } }`, 422 `Invalid profile payload`, 429 (корзина `PROFILE`,
  20 / 15 мин вместе с завершением сеансов); `POST /email { email, password }` → 200 `{ user }`,
  422 `Invalid email payload`, 429 (корзина `PASSWORD`, 5 / 15 мин), 422 `same-email`, 403
  `wrong-password`, 409 `{ message: "An account with this email already exists" }`.
  Правило имени вынесено из регистрации в `userFullNameValidationSchema` (shared).
- **Email.** `UserRepository.updateEmail` в транзакции блокирует строку (`FOR UPDATE`), берёт
  прежний адрес и пишет новый (нормализованный); занятость решает только уникальный индекс
  `users_email_unique` (`UserEmailTakenError` → 409), поэтому гонка двух аккаунтов за адрес даёт
  один 200 и один 409 (тест репозитория). В той же транзакции удаляются токены сброса
  (`revokeAllOfUser`). Сеансы не завершаются. После коммита письмо `email-changed`
  (`getEmailChangedMail`) уходит через `notifyDetached` только на прежний адрес, новый в нём —
  `maskEmail` (`a***@example.com`, первая кодовая точка), без имени.
- **Имя** читается живым: владелец в `GET /documents` и `GET /spaces`, автор комментария,
  действующее лицо уведомления — `account-name-live-reads.test.ts`; присутствие берёт имя из
  следующего билета (тест на контроллере билета), соединения не закрываются.
- **Frontend:** на `/settings` перед Password разделы Profile («Full name», «Save name») и Email
  («You sign in with …», «New email», «Current password», «Change email»); свой же адрес
  отклоняется у поля без запроса; отказы — `role="alert"` с сохранённым текстом и фокусом на
  нужном поле; после успеха `router.refresh()`, и `UserMenu` показывает новое имя и пишет новый
  email в `meta.lastUser` (эффект `refreshLastUser` по `[userId, email]`, тест в
  `user-menu.test.tsx`). Действия `accountProfileUpdateAction`, `accountEmailChangeAction`;
  `requestAccount` отображает 409 без кода в `email-taken`, 422 `same-email` в `same-email`.
- **Тесты:** `account.test.ts` (+9), `account-name-live-reads.test.ts` (2),
  `mask-email.helper.test.ts` (3), `user.repository.test.ts` (+4), `account-actions.test.ts`
  (+4), `account-settings.test.tsx` (+7), `user-menu.test.tsx` (+1).

### Решено без владельца

- Смена email тратит ту же корзину `PASSWORD` (5 / 15 мин на пользователя), что и смена пароля
  (и удаление тикета 06): все три проверяют пароль, отдельные корзины дали бы 15 догадок пароля
  за окно вместо 5. Так и задумано комментарием `AccountLimit` тикета 04.
- Ответ 200 обоих маршрутов — `{ user: { id, email, fullName } }`, форма `GET /auth/me`.
- Тот же email — 422 с кодом `same-email` и сообщением «This is already the email of your
  account» (в ADR код не назван; без кода фронтенд не отличил бы его от нарушения схемы).
  Проверяется после ограничителя и до пароля; повтор той же смены, пришедший параллельно,
  ловится по заблокированной строке и тоже даёт 422.
- 409 занятого адреса — без `code`, как у регистрации (ADR называет только сообщение).
- Удалённый между проверкой сеанса и записью аккаунт при смене имени — 500 (окно в
  миллисекунды; при смене email — 403, как у смены пароля).
- Текст письма: «The email of your Driftless account was changed to a***@example.com. This
  address no longer signs in to the account and gets no more mail about it. If you didn't do
  this, someone else may know your password. Open Driftless on a device that is still signed in,
  change your password and set your email back in Settings.» — сеансы не завершаются, поэтому
  письмо ведёт к ещё открытому устройству.
- ADR (решение 14) и тикет называют «участников в диалогах Share» живым чтением имени, но диалоги
  Share показывают email, а не имя; менять там нечего.

### Проверка в браузере

Свои серверы: frontend `127.0.0.1:3100` (`next dev`), backend `3101` на `driftless_test` с
`SMTP_HOST=localhost`, Playwright-скрипт в `/tmp/claude-impl-05/`, два одноразовых пользователя
(удалены в конце).

- `01-settings-before.png` — `/settings`: разделы Profile (имя «Ada Owner»), Email (текущий
  адрес), Password, Sessions.
- `02-name-saved-sidebar-shows-new-name.png` — введено «  Ada Renamed », поле после ответа
  «Ada Renamed», строка «Name saved.», в меню пользователя «Ada R.».
- `03-member-list-owner-new-name.png` — список второго пользователя (таблица): владелец общего
  документа «Ada Renamed», «Ada Owner» нигде нет.
- `04-email-wrong-password.png` — неверный пароль: alert «The current password is incorrect».
- `05-email-taken.png` — адрес второго пользователя заглавными: alert «An account with this
  email already exists», введённый текст на месте.
- `06-email-changed.png` — успех: «Email changed to …-renamed@example.com. A notice went to your
  previous address.», поля очищены, «You sign in with» — новый адрес; `GET /auth/me` этого
  сеанса — 200 с новым адресом.
- Mailpit: на прежний адрес одно письмо «The email of your Driftless account was changed» с
  `e***@example.com`, без полного нового адреса и без имён; на новый адрес — ни одного.
- `07-signed-in-with-new-email.png` — вход с новым адресом в чистом браузере: список документов,
  «Ada R.»; вход со старым адресом — 401.
