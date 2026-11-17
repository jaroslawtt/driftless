# 02 — Service worker, манифест и пустой offline shell (frontend)

Type: task
Status: open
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

- После онлайн-визита и перехода в DevTools «Offline» навигация на `/` показывает shell, а
  не ошибку браузера.
- Онлайн ни один ответ страницы не берётся из SW; server actions и websocket работают.
- Новая версия SW заменяет старую без ручной очистки (`skipWaiting` не ломает открытые
  вкладки: решить в ADR).
- Chrome считает приложение устанавливаемым (Lighthouse/DevTools → Application → Manifest
  без ошибок), установленное окно открывается на `/` и работает как вкладка.
- Тест SW-логики vitest (маршрутизация запросов как чистая функция).
- `CLAUDE.md`: абзац про SW и список того, что он не перехватывает.
