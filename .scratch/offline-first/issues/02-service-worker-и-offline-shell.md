# 02 — Service worker, манифест и пустой offline shell (frontend)

Type: task
Status: done 2026-11-17T02:59Z
PR: #181
Branch: offline-first/02
Blocked by: 01
Source: ADR-0023 (тикет 01)

## Суть

Приложение ставит service worker, который кэширует статику (`_next/static`, шрифты, иконки)
и, когда навигация не дошла до сервера, отвечает клиентским offline shell. Тикет не читает
данные: shell пока пишет «You're offline» и ссылку «Try again». Online-страницы не
меняются: ни одна не кэшируется.

## Где в коде

- Новый `frontend/public/sw.js` (или сборка в `app/`, если ADR выберет генерацию):
  precache статики, `fetch`-обработчик только для `navigate` и GET статики.
- **Не перехватывать**: POST server actions (заголовок `Next-Action`), `?_rsc=`,
  `/session-expired`, `/auth/*`, `/share/*`, websocket (SW его и не видит).
- Новый маршрут `frontend/src/app/offline/` — клиентский shell (`"use client"`).
- Регистрация: клиентский компонент в `frontend/src/app/layout.tsx`, только в production
  и по явному флагу в dev (SW в dev мешает hot reload; проверять на `127.0.0.1:3100`).
- `frontend/src/proxy.ts` — добавить `/offline` в `APP_ROUTE_ACCESS` и matcher.
- PWA (решение владельца 2026-11-08): `app/manifest.ts` (`name`, `short_name`,
  `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `theme_color`, `background_color`),
  значки 192 и 512 px (обычный и `maskable`) в `frontend/public/`, `apple-touch-icon` и
  `viewport`-тема в `layout.tsx`. `proxy.ts` уже пропускает `webmanifest` (matcher).
  Манифест и значки отдаются без сессии, иначе браузер не установит приложение.
- `frontend/next.config.ts` — заголовок `Service-Worker-Allowed`, если нужен.

## Критерии приёмки

- [x] После онлайн-визита и перехода в DevTools «Offline» навигация на `/` показывает shell, а
  не ошибку браузера.
  - evidence: review pass · PR #181 · - - · d5367e0706bfb1f89d0ec9a7fbdba21fd479a267
- [x] Онлайн ни один ответ страницы не берётся из SW; server actions и websocket работают.
  (Сеть первой, server actions и `?_rsc=` вне обработчика — тест маршрутизации; живой прогон
  server actions и websocket не делался.)
  - evidence: review pass · PR #181 · - - · d5367e0706bfb1f89d0ec9a7fbdba21fd479a267
- [x] Новая версия SW заменяет старую без ручной очистки (`skipWaiting` не ломает открытые
  вкладки: решить в ADR).
  - evidence: review pass · PR #181 · - - · d5367e0706bfb1f89d0ec9a7fbdba21fd479a267
- [ ] Chrome считает приложение устанавливаемым (Lighthouse/DevTools → Application → Manifest
  без ошибок), установленное окно открывается на `/` и работает как вкладка.
  Не проверено: в прогоне нет GUI Chrome; манифест и значки отдаются.
- [x] Тест SW-логики vitest (маршрутизация запросов как чистая функция).
  - evidence: review pass · PR #181 · - - · d5367e0706bfb1f89d0ec9a7fbdba21fd479a267
- [x] `CLAUDE.md`: абзац про SW и список того, что он не перехватывает.
  - evidence: review pass · PR #181 · - - · d5367e0706bfb1f89d0ec9a7fbdba21fd479a267

## Результат

Сделано на ветке `offline-first/02`.

- `frontend/public/sw.js` — продукт сборки (в git не лежит): `scripts/generate-sw.mjs`
  (запускается в `pnpm build`, для dev — `pnpm --filter @driftless/frontend sw:generate`)
  склеивает `sw/sw.template.js` с чистой функцией `sw/get-request-route.ts` и вписывает
  идентификатор сборки. Install кладёт shell, ссылки на `/_next/static/**` из его HTML,
  шрифты из CSS и три значка в один кэш `shell-<buildId>` (всё или ничего), затем
  `skipWaiting`; activate делает `clients.claim()` и удаляет остальные `shell-*`.
- Маршрут shell назван `/offline-shell` (как в ADR-0023, решение 1), а не `/offline`, как
  в этом тикете: он вне `APP_ROUTE_ACCESS`, чтобы прокси пропускал его без сессии, поэтому
  `/offline` в `APP_ROUTE_ACCESS` не добавлялся. В `matcher` добавлено исключение `sw.js`.
- Решено без владельца: `skipWaiting` после полной записи кэша (ADR, решение 8); регистрация
  не на `/sign-in` и `/sign-up`; флаг dev — `NEXT_PUBLIC_SERVICE_WORKER=1`.
- Значки (буква «S» на тёмном фоне) нарисованы заново через `rsvg-convert`; это заглушка до
  настоящего дизайна.
- Проверено в Chromium (Playwright, `next build` + `next start` на `127.0.0.1:3100`,
  `setOffline`): после онлайн-визита без сети `/`, `/documents/<uuid>`,
  `/?tab=archived&view=table&q=x`, `/documents/new?draft=abc` показывают «You're offline»,
  адрес сохранён, ошибок и предупреждений в консоли нет; `/session-expired` без сети — ошибка
  браузера (не перехватывается); после пересборки `sw.js` старый кэш удалён, остался один.

Не проверено: панель установки Chrome (Application → Manifest, Lighthouse) и установленное
окно — нет GUI Chrome в этом прогоне; манифест отдаётся (200, `application/manifest+json`)
и содержит нужные поля и значки. Firefox и WebKit не проверялись.

Проверка (PR #181, VERIFIED с первого раунда): отмечено (low) — `activate` в
`frontend/sw/sw.template.js` удаляет прежние кэши `shell-*` и забирает открытые вкладки, поэтому
вкладка со сборкой прошлой версии может не найти поздно загружаемый кусок кода (расхождение
версий при выкладке). ADR-0023, решение 8, это принимает; учесть в тикетах 05 и 07. Значки —
временные (буква «S» на тёмном квадрате).
