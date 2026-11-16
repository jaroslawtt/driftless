# 06 — Почтовая доставка: IMailer, SMTP, Mailpit, письма об уведомлениях (backend)

Type: task
Status: open 2026-11-16T00:00Z
Branch: notifications/06
Blocked by: 03
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Общий пакет отправки почты и письма по уведомлениям. Этот тикет строит доставку, которую затем использует эпик `account` (сброс пароля, подтверждение email): `account` берёт `IMailer`, а не пишет свой транспорт. Без настроенного SMTP ничего не отправляется.

## Срез работ

1. `backend/src/libs/packages/mailer/`: интерфейс `IMailer` (`send({ to, subject, text })`), реализации SMTP (библиотека по решению ADR, проверить на Bun) и «никакой» (`MAIL_TRANSPORT=none`, по умолчанию), тестовая подмена.
2. Конфиг: `SMTP_URL` (или `SMTP_HOST`/`PORT`/`USER`/`PASSWORD`), `MAIL_FROM`, `MAIL_TRANSPORT` в `backend/src/libs/packages/config/` (Zod; в prod обязательны вместе), в `backend/.env.example`; тест, что `bun-test.setup.ts` не даёт разработческому SMTP попасть в тесты (по образцу `HISTORY_RESTORE_ENABLED`).
3. `docker-compose.yml`: сервис `mailpit` (SMTP 1025, веб 8025), без влияния на `postgres`.
4. Отправитель `NotificationEmailSender` в `notifications`: цепочка таймера как у `NotificationPurger`, строки с `read_at is null`, `emailed_at is null`, старше 2 минут, тип включён по почте; письмо без текста комментария и без названия документа (решение ADR), с адресом ссылки на приложение; `emailed_at` ставится только после успешной отправки, сбой логируется (`toSafeLogEntry`), повтор на следующем круге, не более 3 попыток; предел 20 писем в час на пользователя.
5. Адрес берётся из `users.email` в момент отправки; удалённый или потерявший доступ получатель письма не получает (та же перепроверка доступа, что при чтении списка).
6. `CLAUDE.md`: «Email delivery (`IMailer`)» с пометкой, что `account` использует его.

## Где в коде

- `docker-compose.yml`, `backend/.env.example`, `backend/src/libs/packages/config/config.package.ts`, `backend/bun-test.setup.ts`, `backend/src/index.ts`.
- Образец: `backend/src/packages/documents/libs/packages/trash-purger/`, `backend/src/libs/packages/token-bucket/`.
- Новый: `backend/src/libs/packages/mailer/`, `backend/src/packages/notifications/libs/packages/email-sender/`.
- `CLAUDE.md`.

## Тесты

`bun test` с фейковым `IMailer`: отправка только по включённой настройке и непрочитанному уведомлению; прочитанное до срока не отправляется; сбой не ставит `emailed_at`; лимит в час; нет текста комментария в теле письма; потерянный доступ — письма нет. Проверка работы реальной SMTP-библиотеки на Bun против Mailpit (ручной шаг, результат в тикете).

## Критерии приёмки

- [ ] `MAIL_TRANSPORT=none` по умолчанию, письма не уходят, приложение работает.
- [ ] С Mailpit непрочитанное уведомление приходит письмом без текста комментария.
- [ ] `IMailer` не знает о `notifications` (его импортирует и `account`).
- [ ] `docker compose up -d` поднимает `postgres` и `mailpit`.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
