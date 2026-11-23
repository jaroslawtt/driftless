# 08 — Видимое название продукта: Larption вместо «Syncpad» и «Driftless»

Type: task
Status: done 2026-11-23T13:40Z
PR: #306
Blocked by: 07
Source: ../spec.md («Тикеты и порядок», строка 08; «Что нужно от владельца»); решение владельца 2026-11-23 — название **Larption**

## Суть

Продукт называет себя двумя именами. Интерфейс пишет «Syncpad» (заголовки страниц вроде
«Archive · Syncpad», манифест PWA, боковая панель, страницы входа, публичная и печатная
страница), а письма, отправитель по умолчанию и имена архивов выгрузки — «Driftless». Владелец
выбрал одно имя: **Larption**. Тикет меняет только то, что видит человек, и берёт имя из одной
константы, чтобы следующее переименование было одной правкой.

## Срез работ

1. Константа `PRODUCT_NAME = "Larption"` в `shared` (рядом с другими общими константами, по
   `.claude/architecture.md`), экспорт через `@shared/index`.
2. Frontend: каждое видимое «Syncpad» — из константы: `metadata.title` и шаблоны заголовков
   (`app/layout.tsx`, страницы `app/**/page.tsx`), `app/manifest.ts` (`name`, `short_name`),
   боковая панель (`app-sidebar.tsx`), страницы входа (`auth-layout.tsx`, `sign-up-aside.tsx`),
   редактор, публичная страница `/p/[token]`, страница печати, экран Documents.
3. Frontend: видимое «Driftless» в текстах (например `sign-in-status.constant.ts:38`, «a different
   Driftless account») — из константы.
4. Backend: темы и тексты писем (`get-password-reset-mail.helper.ts`, `get-google-linked-mail.helper.ts`,
   `get-google-unlinked-mail.helper.ts`, `get-account-deleted-mail.helper.ts`,
   `get-email-changed-mail.helper.ts` и остальные `get-*-mail.helper.ts`) — из константы.
5. Backend: `DEFAULT_MAIL_FROM` (`environment.validation-schema.ts:10`) — `Larption
   <no-reply@larption.local>`; пример в `backend/.env.example` и сообщение об ошибке схемы
   (`:101`) — тоже.
6. Backend: имена архивов выгрузки (`document-export.service.ts`: `driftless-selection-<дата>.zip`,
   `driftless-documents-<дата>.zip`) — `larption-selection-…`, `larption-documents-…`.
7. Тесты, которые сравнивают эти тексты (unit, процессные, e2e `e2e/**`), — по новой константе или
   новому тексту; `grep` после правки находит «Syncpad» нигде в `frontend/src`, `backend/src`,
   `shared/src`, `e2e/`.
8. `CLAUDE.md` (корень и файлы `docs/features/`, которые сделал тикет 07): упоминания видимого
   имени «Syncpad» в описаниях экранов — Larption; заголовок и описание репозитория «Driftless»
   как имя кода остаются.

**Не меняется** (внутренние имена; их смена потеряла бы данные пользователей или сломала бы
развёртывание): имена пакетов `@driftless/*`, базы `driftless` / `driftless_test`, cookie,
IndexedDB `driftless-local-copies` и `driftless-offline`, ключ `localStorage` `driftless-theme`,
канал `BroadcastChannel`, заголовки `X-Driftless-*`, `Symbol.for("driftless.*")`, папка
репозитория.

## Где в коде

- `frontend/src/app/manifest.ts`, `frontend/src/app/layout.tsx`, `frontend/src/app/**/page.tsx`
  (`grep -rl Syncpad frontend/src` на 2026-11-23 даёт около 20 файлов без тестов).
- `frontend/src/libs/components/app-sidebar/app-sidebar.tsx`,
  `frontend/src/_pages/(auth)/libs/components/auth-layout/auth-layout.tsx`,
  `frontend/src/_pages/(auth)/libs/components/sign-up-aside/sign-up-aside.tsx`,
  `frontend/src/_pages/(auth)/libs/constants/sign-in-status.constant.ts:38`.
- `backend/src/packages/*/libs/helpers/get-*-mail.helper.ts`.
- `backend/src/libs/packages/config/libs/validation-schemas/environment.validation-schema.ts:10`, `:101`.
- `backend/src/packages/document-export/document-export.service.ts` (имена архивов).

## Тесты

- Unit-тест константы не нужен; тесты писем проверяют тему с `PRODUCT_NAME`.
- Тест, который читает исходники `frontend/src`, `backend/src`, `shared/src` и падает на строке
  `Syncpad` (по образцу `color-literals.test.ts`), чтобы старое имя не вернулось.
- Существующие тесты заголовков страниц, манифеста, писем и выгрузки — на новое имя.

## Критерии приёмки

- [ ] `PRODUCT_NAME` в `shared` — единственное место, где написано «Larption» в коде (кроме тестов
      и `DEFAULT_MAIL_FROM`, если строка шаблона требует литерала).
  - evidence: commit pass · feat(branding): Larption as the visible product name from one constant · - - · c95b339cc91745921eb03c73ee54a5b53c119046
  - evidence: review pass · PR #306 · - - · f0426de88f8bd2dbf89e0074d72b800cfe5d8edc
- [ ] `grep -rn Syncpad frontend/src backend/src shared/src e2e` ничего не находит, и тест об этом
      проходит.
  - evidence: test-run pass · `pnpm test` exit 0 · mac - · c95b339cc91745921eb03c73ee54a5b53c119046
  - evidence: review pass · PR #306 · - - · f0426de88f8bd2dbf89e0074d72b800cfe5d8edc
- [ ] Письма (сброс пароля, смена пароля, смена email, удаление аккаунта, Google, «Set a
      password») говорят «Larption»; отправитель по умолчанию — `Larption <no-reply@larption.local>`.
  - evidence: test-run pass · `pnpm test` exit 0 · mac - · c95b339cc91745921eb03c73ee54a5b53c119046
  - evidence: review pass · PR #306 · - - · f0426de88f8bd2dbf89e0074d72b800cfe5d8edc
- [ ] Архивы выгрузки называются `larption-selection-<дата>.zip` и `larption-documents-<дата>.zip`.
  - evidence: test-run pass · `pnpm test` exit 0 · mac - · c95b339cc91745921eb03c73ee54a5b53c119046
  - evidence: review pass · PR #306 · - - · f0426de88f8bd2dbf89e0074d72b800cfe5d8edc
- [ ] Ключи IndexedDB, `localStorage`, cookie и заголовки не изменились (diff их не трогает).
  - evidence: commit pass · feat(branding): Larption as the visible product name from one constant · - - · c95b339cc91745921eb03c73ee54a5b53c119046
  - evidence: review pass · PR #306 · - - · f0426de88f8bd2dbf89e0074d72b800cfe5d8edc
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
  - evidence: gate pass · `gate fast` exit 0 · mac - · c95b339cc91745921eb03c73ee54a5b53c119046
  - evidence: review pass · PR #306 · - - · f0426de88f8bd2dbf89e0074d72b800cfe5d8edc

## Проверка

Открыть `/sign-in`, `/`, документ, `/settings`, публичную страницу и печать: заголовок вкладки и
надписи — Larption. Письмо сброса пароля в Mailpit — тема и текст с Larption.

## Вне тикета

- Переименование внутренних имён (пакеты, база, хранилища браузера) — отдельный эпик с переносом
  данных, если владелец решит.
- Логотип и иконки PWA.
- Описание продукта (строка TODO в `CLAUDE.md`) — текст владельца.

## Результат

Сделано (ветка `debt-cleanup/08`):

1. `PRODUCT_NAME = "Larption"` в `shared/src/libs/constants/product-name.constant.ts`, экспорт из `@shared/index`.
2. Frontend: заголовки страниц (`layout.tsx`, `app/**/page.tsx`, `documents.tsx`, `document-editor.tsx`, страницы публикации и печати), `manifest.ts`, боковая панель, `auth-layout`, `sign-up-aside`, текст в «Appearance», статус Google в `sign-in-status.constant.ts` — из константы.
3. Backend: темы и тексты пяти почтовых helper-ов — из константы; `DEFAULT_MAIL_FROM` и сообщение схемы строятся из `PRODUCT_NAME` (`Larption <no-reply@larption.local>`), литерал остался только в `.env.example`; архивы `larption-selection-…` и `larption-documents-…`.
4. Тесты и e2e переведены на новое имя; новый тест `shared/src/libs/constants/product-name.test.ts` сканирует `frontend/src`, `backend/src`, `shared/src`, `e2e` и падает на старом имени. `docs/features/*.md` обновлены.

Оставлено намеренно (внутренние имена): `@driftless/*`, базы `driftless`/`driftless_test`, ключи `driftless-local-copies`, `driftless-offline`, `driftless-theme`, `BroadcastChannel`, `X-Driftless-*`, `Symbol.for("driftless.*")`, advisory-lock имена, заголовок и описание репозитория в `CLAUDE.md` («Driftless» как имя кода), строка TODO с описанием продукта, имена старых ADR и тикетов.

Команды: `gate fast` — green (EXIT=0); `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0 (первый запуск gate был красным только на собственном тесте, который находил старое имя в своём комментарии). Скриншоты заголовков и браузерная проверка письма в Mailpit не делались: заголовки и темы писем проверяют unit-тесты.

Доработка после ревью (f0426de): первое ревью отклонило PR — в `appearance-section.tsx` новый импорт встал выше `"use client";`, и Prettier превратил директиву в пустое выражение `("use client");`; директива возвращена первой строкой. Там же: отправитель по умолчанию и сообщение схемы строятся из `PRODUCT_NAME`, два импорта `@shared/index` в `documents.tsx` объединены, добавлена проверка имени архива `larption-selection-<дата>.zip` (`document-export-set.test.ts:478`). Повторное ревью — VERIFIED, `gate fast` на f0426de — green (EXIT=0).
