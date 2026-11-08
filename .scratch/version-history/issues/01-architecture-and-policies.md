# 01 — Модель истории и протокол восстановления (docs)

Type: task
Status: done 2026-11-08T22:46Z
PR: #95
Branch: version-history/01
Blocked by: —
Source: запрос владельца 2026-11-08; ../spec.md; ADR-0010 и ADR-0014

## Суть

Принять архитектурное решение, на которое смогут опираться остальные тикеты.
Автоматические и именованные версии, просмотр текущими участниками и
восстановление только владельцем приняты владельцем 2026-11-09 в ADR-0017.

## Срез работ

1. Выбрать формат независимо воспроизводимой версии и JSON-предпросмотра,
   идентификатор версии, schemaVersion, время, тип, название и атрибуцию.
2. Сопоставить восстановление внутри прежней Yjs-истории и новое поколение
   состояния. Определить границу операции, порядок checkpoint/commit/publish,
   защиту всех записей старой комнаты и критерий устаревшего подтверждения.
3. Определить поведение онлайн-клиентов, Undo, старых connection tickets,
   офлайн-правок и существующего «Save as a copy». Не считать применение
   старого update откатом и не использовать счётчик version как готовую защиту.
4. Согласовать роли, доступ новым участникам к прежней истории, архив и корзину,
   постоянное удаление, ограничения схем, сроки/бюджеты и политику очистки.
5. Определить исходную версию старых документов, периодичность и дедупликацию
   автоматических точек. Именованные и предвосстановительные точки защищены
   от обычной очистки, но имеют явный бюджет и понятный отказ.
6. Записать контракт с будущим offline-first, не делая его реализацию зависимостью.

## Где в коде

- Новый `docs/adr/<свободный-номер>-document-version-history.md`; номер резервируется
  перед реализацией, не берётся из этого плана. Принятые ADR не переписываются.
- Выделен `docs/adr/0017-document-version-history.md`: ссылка на ADR-0016 уже есть
  у черновика offline-first. `CONTEXT.md` — термины версии и восстановления.
- `backend/src/packages/documents/document.model.ts`, `document.repository.ts`
  рядом с ним — счётчик version и существующие записи состояния.
- `backend/src/packages/collaboration/libs/packages/room-registry/room-registry.package.ts`
  — живое состояние и сохранение комнаты.
- `frontend/src/_pages/document-editor/libs/helpers/create-collaboration-connection.helper.ts`
  — `reloaded-elsewhere` и отправка локального состояния.
- `docs/adr/0010-real-time-collaboration-crdt.md`,
  `docs/adr/0014-offline-local-copies.md` — исходные ограничения, ссылки из нового ADR.
- `.scratch/offline-first/issues/07-возврат-сети-sync-конфликты-sign-out.md`
  — будущий потребитель протокола; `CLAUDE.md` — ссылка на принятое решение.

## Тесты

ADR содержит проверяемую таблицу: два онлайн-клиента, отложенный flush, клиент
без сети, конкурентное подтверждение, повтор запроса, сбой базы и перезапуск.
Для каждого указаны ожидаемый итог, сохранённые данные и запрет на старые записи.
Кода в этом тикете нет; форма HANDOFF проверяется штатным скриптом, если менялась.

## Критерии приёмки

- [x] Владелец принял ADR; предложения явно подтверждены или заменены.
  - evidence: owner-check pass · Owner accepted ADR-0017 in chat on 2026-11-09: yes, implement · mac dev · 78711900ace33cbc9b17a6a6db4770c5755fa122
- [x] Выбранный протокол покрывает базу, комнату, подключение, Undo и локальные копии.
  - evidence: review pass · PR #95 independent document review VERIFIED; future implementation not runtime-verified · - - · 726bb7b7dc3fbb18e2e89213a390107db7d79712
  - evidence: commit pass · ADR-0017 documentation merged in PR #95; document-level criterion reviewed VERIFIED; implementation deferred · - - · 486b548c110ca2c3e10f4fb9d781bae285b9b66a
- [x] Числовые параметры обоснованы; нет неограниченной автоматической истории.
  - evidence: review pass · PR #95 independent document review VERIFIED; future implementation not runtime-verified · - - · 726bb7b7dc3fbb18e2e89213a390107db7d79712
  - evidence: commit pass · ADR-0017 documentation merged in PR #95; document-level criterion reviewed VERIFIED; implementation deferred · - - · 486b548c110ca2c3e10f4fb9d781bae285b9b66a
- [x] Матрица отказов и границы транзакции однозначны; последующие тикеты
  не требуют самостоятельно выбирать несовместимые способы восстановления.
  - evidence: review pass · PR #95 independent document review VERIFIED; future implementation not runtime-verified · - - · 726bb7b7dc3fbb18e2e89213a390107db7d79712
  - evidence: commit pass · ADR-0017 documentation merged in PR #95; document-level criterion reviewed VERIFIED; implementation deferred · - - · 486b548c110ca2c3e10f4fb9d781bae285b9b66a
- [x] Зафиксированы связь с offline-first и изменения документации без
  изменения текста старых принятых решений.
  - evidence: review pass · PR #95 independent document review VERIFIED; future implementation not runtime-verified · - - · 726bb7b7dc3fbb18e2e89213a390107db7d79712
  - evidence: commit pass · ADR-0017 documentation merged in PR #95; document-level criterion reviewed VERIFIED; implementation deferred · - - · 486b548c110ca2c3e10f4fb9d781bae285b9b66a

## Результат

- Подготовлен ADR-0017 в [PR #95](https://github.com/jaroslawtt/driftless/pull/95)
  со статусом «принято владельцем 2026-11-09». Первый критерий выполнен;
  PR #95 влит 2026-11-09, commit 486b548; последующие тикеты могут начинаться.
- Владелец подтвердил: автоматические и именованные версии,
  восстановление владельцем, доступ к истории с начала текущего членства,
  поколение документа и числовые лимиты. Обоснования и матрица сбоев — в ADR.
- Проверка существующего приложения: GATE_SCOPE=all, gate fast — exit 0
  с явной строкой green (lint, typecheck, test). Это не проверка будущей
  реализации протокола: в тикете изменяются только документы.
- Независимое ревью: VERIFIED, замечаний нет; документ покрывает критерии 2–5.
  Повторный gate fast по всему проекту, форма HANDOFF, privacy и diff — exit 0.
  Act on: нет; Consider: нет; Noted: нет; Dismissed: нет.
  Review depth: low (в профиле нет review.depth.wave); Review tokens: не измерены.
