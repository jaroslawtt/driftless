# 07 — Возврат сети: синхронизация, конфликты, Sign out (frontend)

Type: task
Status: open
Branch: offline-first/07
Blocked by: 04, 05, 06
Source: ADR-0023; ADR-0014, решения 6 и 7

## Суть

Когда сеть вернулась, открытая offline-страница переходит в обычный режим: подключается к
комнате, отправляет накопленные правки, создаёт ожидающие черновики. Отзыв доступа,
Trash, удаление и устаревшая схема за время offline обрабатываются через существующий
«Save as a copy». Sign out стирает снимки, очередь и кэши service worker.

## Где в коде

- Переход offline → online: `document-save-provider.tsx` — соединение создаётся, когда
  есть ticket; `createCollaborationConnection` отправляет sync step 2 из снимка + local copy.
- Конфликт `reloaded-elsewhere` после долгой offline-сессии: решение ADR-0023, по умолчанию
  — «Save as a copy» (код `useSaveAsCopy` уже есть).
- Закрытия 4403/4410/4404/4426 — статусы и `COPY_ACTIONS` из `save-status.tsx`.
- Истёкшая cookie: возврат даёт 4401 → `/session-expired` (копии и снимки сохраняются, как
  сегодня копии; решение ADR).
- `SignOutForm` (`libs/components/sign-out-form/`) и `deleteLocalCopiesOfUser`: добавить
  стирание `offline-snapshots` и `caches.delete` SW; сообщение `signed-out` по
  `BroadcastChannel` останавливает offline-страницы других вкладок.
- Фоновая синхронизация без открытой вкладки (Background Sync API) — вне тикета, если ADR
  не решит иначе.

## Критерии приёмки

- [ ] Правка без сети на снимке старой генерации после restore (ADR-0017) при возврате
      сети даёт «Save as a copy» (4411 / 409 `generation-changed`), не двойной текст.
- [ ] После истечения срока сессии offline shell ничего не показывает, снимки стёрты,
      неотправленные копии на месте и уходят после входа того же пользователя.
- Сценарий: онлайн-визит → Offline → правка и новый документ → Online: правка и документ на
  сервере, статус «Saved».
- Права документа отозваны во время offline → «Save as a copy», данные не теряются.
- Sign out с офлайн-данными: предупреждение (как сегодня о неотправленных правках), после
  него в IndexedDB и Cache Storage ничего от пользователя.
- Тесты на каждый путь; ручная проверка в браузере по сценарию выше.
- `CLAUDE.md` и `HANDOFF.md` обновлены; эпик закрыт.
