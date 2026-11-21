# 05 — Включение для всех: System по умолчанию, «Appearance» и «Theme»

Type: task
Status: done 2026-11-21T17:32Z
PR: #273
Blocked by: 03, 04
Source: ../spec.md (решения 2–5); docs/product/critic/dark-theme-2026-11-21.md (замечание 1); ADR-0028

## Суть

Палитры полны (тикеты 02–04), теперь тему видят все: без ключа `driftless-theme` скрипт следует
теме ОС (System), и появляется выбор «System / Light / Dark». До этого тикета main ни разу не
показывал наполовину тёмную тему тому, кто о ней не просил.

## Срез работ

1. Скрипт: нет ключа или ошибка хранилища — System (`matchMedia("(prefers-color-scheme: dark)")`);
   `light` и `dark` — явный выбор. Хранилище следит за сменой темы ОС в режиме System.
2. Раздел «Appearance» в `/settings` (`RadioGroup` System, Light, Dark, перед «Export») и подменю
   «Theme» в `UserMenu` (над «Make available offline»), оба на хранилище тикета 02; до гидратации
   ни один пункт не отмечен; выбор действует сразу и синхронизируется между вкладками.
3. На время смены класса переходы выключаются на один кадр (решение 5).
4. `ui/sonner.tsx` читает нашу тему (локальная правка, как `sonner.tsx:12–13`); `next-themes`
   удалён из `frontend/package.json` и `pnpm-lock.yaml`.

## Где в коде

- Модуль скрипта и хранилище тикета 02, `frontend/src/app/layout.tsx`.
- `frontend/src/_pages/settings/libs/components/account-settings/account-settings.tsx`.
- `frontend/src/libs/components/user-menu/user-menu.tsx`, `ui/sonner.tsx`.

## Тесты

Сначала падающие: функция скрипта (нет ключа + ОС тёмная — `dark`, + ОС светлая — без класса),
хранилище (`matchMedia` change, `storage`), раздел и меню (выбор пишет ключ и меняет класс).

## Критерии приёмки

- [ ] Без ключа тема следует ОС: тест функции скрипта на обоих значениях `matchMedia`.
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/libs/helpers/get-theme-script` exit 0 · mac - · 60cbe279dd4a15bd78d20da0956d32e300f45b9d
  - evidence: review pass · PR #273 · - - · d61ce574e7c2a6487a5d7117fa77a90a41410048
- [ ] «Appearance» и «Theme» меняют тему сразу; другая вкладка следует (тест на `storage`).
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/libs/packages/theme frontend/src/_pages/settings frontend/src/libs/components/user-menu` exit 0 · mac - · 60cbe279dd4a15bd78d20da0956d32e300f45b9d
  - evidence: review pass · PR #273 · - - · d61ce574e7c2a6487a5d7117fa77a90a41410048
- [ ] `grep -rn "next-themes" frontend/src frontend/package.json` — пусто.
  - evidence: commit pass · feat(dark-theme): System by default, Appearance section and Theme submenu (dark-theme/05) · - - · 60cbe279dd4a15bd78d20da0956d32e300f45b9d
  - evidence: review pass · PR #273 · - - · d61ce574e7c2a6487a5d7117fa77a90a41410048
- [ ] Гидратация `/settings` без ошибок в консоли (тест страницы).
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/_pages/settings` exit 0 · mac - · 60cbe279dd4a15bd78d20da0956d32e300f45b9d
  - evidence: review pass · PR #273 · - - · d61ce574e7c2a6487a5d7117fa77a90a41410048
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
  - evidence: gate pass · `gate fast` exit 0 · mac - · 60cbe279dd4a15bd78d20da0956d32e300f45b9d
  - evidence: review pass · PR #273 · - - · d61ce574e7c2a6487a5d7117fa77a90a41410048

## Проверка

- `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
- Глазами: ОС в тёмной теме — приложение тёмное без ключа; выбор Light в меню — светлое во всех
  вкладках.

## Вне тикета

- Выбор в аккаунте (спека, «Вне эпика»).

## Результат

Сделано: скрипт `<head>` без ключа (и при `system`, мусоре, падающем хранилище) спрашивает `matchMedia`;
`isSystemEnabled` убран. Хранилище `libs/packages/theme/theme.ts`: `system | light | dark`,
`setThemeChoice` (ключ, класс `dark`, `color-scheme`, теги `theme-color`, переходы выключены на два
кадра), `useResolvedTheme` для sonner, следование `matchMedia change` и `storage`. Раздел «Appearance»
(`AppearanceSection`) перед «Export all documents», подменю «Theme» в `UserMenu`. `next-themes`
удалён (`grep` пуст). Allow-list `color-literals.test.ts` — пять файлов, как было.

Решено без владельца:
- Значение ключа, не равное `light`/`dark` (мусор, `system`), читается как System, не как светлая тема.
- Выбор System удаляет ключ, а не пишет `system`: «нет ключа» и есть System по ADR.
- Скрипт красит `theme-color` явным `#ffffff` только при явном `light` (иначе при тёмной ОС
  остался бы тёмный цвет окна); при System и светлой ОС теги остаются на своих media-запросах.
- Хранилище применяет тему из своих подписчиков (`UserMenu` есть на всех страницах с сайдбаром),
  отдельного глобального слушателя нет.
- Тест гидратации — на `AppearanceSection` (единственный новый компонент `/settings`, чьё
  состояние зависит от браузера), не на всей странице.


Ревью, раунд 1 — REJECTED (находка med), доработка в раунде 2 (d61ce57, VERIFIED): наблюдатель скрипта `<head>` в течение 10 с после загрузки
перекрашивал `theme-color` захваченным при загрузке цветом, а `pauseTransitions()` добавляет и убирает
`<style>` в `<head>`, будя наблюдателя и откатывая `applyTheme`. Теперь `paint` читает состояние в момент
вызова: класс `dark` на `<html>` — тёмный цвет, явный `light` в хранилище — светлый, System и светлая ОС —
теги не трогает (их красит `applyTheme`). Тесты `theme.test.tsx` («head script's observer still alive»)
запускают настоящий скрипт и меняют тему и `<head>`; мутант `if (true)` в `paint` их краснит.

Решено без владельца:
- Править скрипт, а не отключать его наблюдателя из хранилища: хранилище не должно знать о скрипте.

Замечено ревью (low): после перезагрузки на странице три тега `theme-color` (React добавляет один при гидратации); скрипт переписывает все. Не проверено в браузере: исправление раунда 2 воспроизведено в jsdom, не на production-сборке.
