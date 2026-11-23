# 07 — Документация: устаревшее в `CLAUDE.md` и `HANDOFF.md`, раздел `CLAUDE.md` по областям, проверка размера корня

Type: task
Status: done 2026-11-23T13:15Z
PR: #304
Blocked by: 01, 02, 03, 04, 05, 06
Source: ../spec.md (решение 8; «Зачем» — Документация); docs/product/critic/debt-cleanup-2026-11-23.md (замечание 1)

## Суть

`CLAUDE.md` — 5746 строк одним файлом, и агент читает его целиком в каждой сессии. Правила
проекта, описания возможностей, журналы проверок и цифры замеров идут вперемешку, а в описаниях
остались обещания «ещё нет» о давно сделанном. Тикет в одном PR тремя коммитами: исправляет
устаревшее, переносит описания возможностей в `docs/features/<область>.md` без потери строк и
ставит проверку, которая не даст корню снова вырасти. Идёт последним: тикеты 01–06 дописывают
`CLAUDE.md` в своих PR, и делить нужно уже итоговый текст.

## Срез работ

1. **Коммит 1 — устаревшее.**
   - Обещания «ещё нет» о сделанном: «no UI yet» (`CLAUDE.md:836`, `:2656`), «no node in the text
     (ticket 03), no Next bridge (ticket 04), no sweeper (ticket 06) yet» (`:1564–1565`), «no UI:
     the dialog is ticket 06» (`:2020`), «no UI: the screen is ticket 06» (`:2730`), «Nothing
     inserts the nodes yet» (`:4637`), и ссылки вида «is ticket 0N's» на сделанные тикеты
     (`:4930`, `:4987`, `:5116` и найденные `grep -n "ticket 0[0-9]'s\|no UI\|yet" CLAUDE.md`):
     заменить ссылкой на раздел, где это описано.
   - В «Return of the network» дописать предел: если Next отвечает, а backend нет, перезагрузка
     по `online` остаётся на странице ошибки.
   - `HANDOFF.md`, «Риски и долги»: убрать закрытое эпиком (взаимоблокировки, нестабильные тесты
     со старыми номерами строк `:158–159`, `:177–179`) и проблемы окружения (битые ссылки
     `node_modules`, `:129–133`); в «Ждёт владельца» — оставленный worktree (`:116`), если его уже
     нет. После правки — `node scripts/check-handoff.mjs` exit 0.
2. **Коммит 2 — только перенос.**
   - Корень `CLAUDE.md`: продукт (строка TODO остаётся до текста владельца), стек и таблица
     пакетов, команды, правила тестовой базы, path aliases, TypeScript, lint, договорённости для
     AI-сессий и оглавление — таблица «область → файл → что внутри» и правило «перед работой в
     области прочитай её файл».
   - `docs/features/`: `auth.md`, `account.md`, `documents.md`, `sharing.md`, `collaboration.md`,
     `editor.md`, `version-history.md`, `comments.md`, `spaces.md`, `notifications.md`,
     `attachments.md`, `export-import.md`, `offline.md`, `web-publishing.md`, `styling.md`,
     `testing.md` (что в каждом — спека, решение 8). Абзац «Verification of …» уходит в файл своей
     области.
   - Одноразовый скрипт проверки (в PR не коммитится): берёт `CLAUDE.md` после коммита 1, для
     каждой непустой строки считает кратность и сверяет с суммой по корню и `docs/features/*.md`.
     Вывод — в описании PR: ноль потерянных, ноль задвоенных, список строк, разрезанных на
     границе абзаца (самый большой — абзац «Driftless is a TypeScript pnpm monorepo…» с `:2910`,
     где описание экрана Documents уходит в `documents.md`), с их новым видом, и список новых строк
     (оглавление, заголовки файлов).
3. **Коммит 3 — защита от роста.**
   - `scripts/check-claude-md.mjs` по образцу `scripts/check-handoff.mjs`: корень не больше 400
     строк (около 300 после переноса плюс запас на четверть); каждый `docs/features/*.md` назван в
     оглавлении корня; каждая строка оглавления указывает на существующий файл; сообщение об
     ошибке говорит, куда переносить текст.
   - Запуск: в начале корневого скрипта `lint` в `package.json`
     (`node scripts/check-claude-md.mjs && eslint …`). `check-handoff.mjs` подключён иначе — через
     `docs.handoff.check` профиля, его запускает только `land` перед документным коммитом; но
     `CLAUDE.md` меняют PR с кодом, а gate fast запускает корневые `lint`, `typecheck`, `test`.
   - Договорённость «Keep this file in sync: when the stack, conventions, or structure change,
     update `CLAUDE.md` in the same change» (`CLAUDE.md:5732–5733`) становится: описание
     возможности пишется в `docs/features/<область>.md` в том же PR; корень получает одну строку
     оглавления, когда появляется новая область; в сам корень идут только стек, команды и
     договорённости; предел корня проверяет `pnpm lint`.

## Где в коде

- `CLAUDE.md:10` (`## Overview`), `:2910` (абзац монорепозитория с описанием экрана Documents),
  `:4017` (`## Commands`), `:4100` (`## Architecture notes`), `:4277` (`### Document editor`),
  `:5689` (`## Linting & formatting`), `:5730–5733` (договорённости).
- `HANDOFF.md:108` («Ждёт владельца»), `:116`, `:118` («Риски и долги»), `:129–133`, `:158–159`,
  `:177–179`.
- `scripts/check-handoff.mjs:29` (`MAX_LINES`), `:61–64` (проверка размера) — образец.
- `package.json:7` (корневой `lint`).
- `docs/adr/0002-handoff-is-a-snapshot-not-a-log.md:131` (guard в том же PR).

## Тесты

Код продукта не меняется. Проверка — скрипты: одноразовая построчная сверка (вывод в PR) и
`scripts/check-claude-md.mjs`, который сам проверяется тремя запусками на временных копиях: корень
в 401 строку, файл в `docs/features/` без строки оглавления, строка оглавления без файла — каждый
выход 1 (вывод в «Результат»).

## Критерии приёмки

- [ ] `grep -nE "no UI yet|Nothing inserts the nodes yet|no sweeper \(ticket 06\) yet" CLAUDE.md docs/features/*.md`
      пуст.
  - evidence: test-run pass · `grep -nE "no UI yet|Nothing inserts the nodes yet|no sweeper" CLAUDE.md docs/features/*.md` empty, exit 1 · mac - · b5371859dd9105896f347f652cfe5cc6d10e363a
  - evidence: review pass · PR #304 · - - · c2ae51de2236c5cc44d175d516a55a4b6f4aad84
- [ ] Построчная сверка: ноль потерянных и ноль задвоенных строк, разрезанные строки
      перечислены (вывод в описании PR).
  - evidence: test-run pass · line multiset comparison before and after the split: 0 lost, 0 doubled · mac - · b5371859dd9105896f347f652cfe5cc6d10e363a
  - evidence: review pass · PR #304 · - - · c2ae51de2236c5cc44d175d516a55a4b6f4aad84
- [ ] `wc -l CLAUDE.md` не больше 400; `node scripts/check-claude-md.mjs` exit 0.
  - evidence: test-run pass · `node scripts/check-claude-md.mjs` exit 0 · mac - · b5371859dd9105896f347f652cfe5cc6d10e363a
  - evidence: gate pass · `gate fast` exit 0 · mac - · b5371859dd9105896f347f652cfe5cc6d10e363a
  - evidence: review pass · PR #304 · - - · c2ae51de2236c5cc44d175d516a55a4b6f4aad84
- [ ] `pnpm lint` запускает проверку: `grep -n "check-claude-md" package.json` находит её в
      скрипте `lint`; три запуска на испорченных копиях дают exit 1.
  - evidence: test-run pass · three runs on broken copies, each exit 1 · mac - · b5371859dd9105896f347f652cfe5cc6d10e363a
  - evidence: review pass · PR #304 · - - · c2ae51de2236c5cc44d175d516a55a4b6f4aad84
- [ ] Договорённость в корне называет `docs/features/<область>.md` и строку оглавления
      (`grep -n "docs/features" CLAUDE.md`).
  - evidence: commit pass · chore(docs): lint fails when the root CLAUDE.md passes 400 lines or the feature index drifts · - - · b5371859dd9105896f347f652cfe5cc6d10e363a
  - evidence: review pass · PR #304 · - - · c2ae51de2236c5cc44d175d516a55a4b6f4aad84
- [ ] `node scripts/check-handoff.mjs` exit 0; в «Риски и долги» `HANDOFF.md` нет закрытого
      эпиком и проблем окружения.
  - evidence: test-run pass · `node scripts/check-handoff.mjs` exit 0 · mac - · b5371859dd9105896f347f652cfe5cc6d10e363a
  - evidence: review pass · PR #304 · - - · c2ae51de2236c5cc44d175d516a55a4b6f4aad84

## Проверка

- `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
- Ревью открывает по оглавлению три случайные возможности и находит их описание.

## Вне тикета

- Описание продукта и название (Syncpad или Driftless) — решение владельца.
- Переписывать старые ADR, которые велят описывать в `CLAUDE.md` (`0009-rich-text-elements.md:243`,
  `0026-google-sign-in.md:819`): договорённость в корне их перекрывает.
- Вложенные `backend/CLAUDE.md` и `frontend/CLAUDE.md` (спека, решение 8: отвергнуто).

## Результат

Сделано (ветка `debt-cleanup/07`, три коммита):

1. Устаревшее: «no UI yet», «Nothing inserts the nodes yet», «no sweeper (ticket 06) yet», «no UI: the dialog/screen is ticket 0N» и ссылки «is ticket 0N's» на сделанные тикеты заменены ссылкой на раздел с описанием. В «Return of the network» дописан предел: при отвечающем Next и недоступном backend перезагрузка по `online` остаётся на странице ошибки. `HANDOFF.md`: убраны битые ссылки `node_modules`, нестабильные тесты со старыми номерами строк и deadlock-строка; `.claude/worktrees/review-documents-02-design` ещё существует, поэтому пункт «Ждёт владельца» оставлен. `check-handoff.mjs` exit 0.
2. Перенос: корень `CLAUDE.md` 5795 -> 271 строка (продукт, оглавление, стек, команды, правила тестовой базы, path aliases, TypeScript, lint, договорённости); 16 файлов `docs/features/*.md`. Построчная сверка кратностей (непустые строки до и после): потеряно 0, задвоено 0, новых 51 (строка про оглавление, таблица, 16 заголовков и 16 вводных строк файлов, строка про предел). Абзац «Driftless is a TypeScript pnpm monorepo…» разрезан по границам строк: две первые строки и описание `shared` с запуском тестов остались в корне, остальное (контроллеры и экран Documents) в `documents.md`; границы 2954/2955 и 3425/3426 исходного текста.
3. `scripts/check-claude-md.mjs` (образец `check-handoff.mjs`): корень не больше 400 строк, каждый `docs/features/*.md` назван в оглавлении, каждая ссылка оглавления ведёт на файл; сообщение говорит, куда переносить. Подключён первым в корневом `lint`. Договорённость «Keep this file in sync» заменена на запись описания в `docs/features/<область>.md` с одной строкой оглавления.

Три запуска на испорченных копиях (корень 411 строк; лишний файл без строки; строка без файла), каждый exit 1:

```
== a
CLAUDE.md — не по форме:
- CLAUDE.md: 411 строк при пределе 400. Описание возможности пишется в docs/features/<область>.md, в корень идут только стек, команды и договорённости
EXIT=1
== b
CLAUDE.md — не по форме:
- docs/features/extra.md не назван в оглавлении CLAUDE.md: добавьте строку таблицы «область → файл»
EXIT=1
== c
CLAUDE.md — не по форме:
- оглавление CLAUDE.md указывает на docs/features/styling.md, а файла нет: создайте его или уберите строку
EXIT=1
```

Команды: `node scripts/check-claude-md.mjs` exit 0; `node scripts/check-handoff.mjs` exit 0; `gate fast` — green (lint, typecheck, test), с первого запуска красных не по файлам тикета не было: два красных прогона были `offline-documents.test.tsx` по таймауту при нагрузке ~70 и отсутствие `backend/.env` в новом worktree.
