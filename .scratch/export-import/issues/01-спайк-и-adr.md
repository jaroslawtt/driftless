# 01 — Спайк библиотек и ADR-0025: выгрузка и импорт документов (docs)

Type: task
Status: done 2026-11-18T18:09Z
PR: #218
Branch: export-import/01
Blocked by: —
Source: ../spec.md (развилки 1–10; разделы «Границы и безопасность», «Связи с другими эпиками», «Тикеты и порядок»); docs/product/critic/export-import-2026-11-18.md

## Суть

Сначала проверить спайком то, чего ни спека, ни критик не запускали (спека, развилка 10;
критик, «What the critic cannot know»), затем записать решения эпика в ADR, чтобы тикеты 02–09
не решали одни и те же развилки по-разному. Кода в репозитории не остаётся: спайк — выброшенный
код в каталоге вне `src` (или в `/tmp`), в репозиторий идут только ADR, числа спайка и правка
спеки. Номер ADR — следующий свободный: 0025 (последний занятый 0024); тикет подтверждает его
при постановке в работу.

ADR неизменны: ADR-0022 и ADR-0024 не переписываются; если ADR-0025 уточняет их решение, в них
допустима только отметка-ссылка «Уточнено ADR-0025».

## Срез работ

1. **Спайк** (спека, развилка 10). Каждый пункт — команда или скрипт с кодом выхода и числами,
   которые попадают в ADR:
   - потоковый zip `fflate` под Bun: бэкенд пишет zip потоком (вложения без сжатия), Next
     отдаёт его через общий `file-bridge` (`frontend/src/libs/packages/file-bridge/file-bridge.package.ts`),
     браузер получает файл, архив распаковывается `unzip -t` без ошибок; память процесса Bun
     не растёт с размером архива (замер на архиве больше 1 GiB);
   - zip64: архив с числом записей больше 65 535 и архив больше 4 GiB читаются `unzip -t` и
     распаковкой `fflate` в браузере; если `fflate` zip64 не пишет — что делает выгрузка
     (записывается в ADR как предел или как замена библиотеки);
   - размер `mammoth` в сборке: `pnpm --filter @driftless/frontend build` до и после
     подключения через `import()` только в диалоге импорта; число байтов отдельного чанка и
     отсутствие `mammoth` в чанках страниц `/` и `/documents/[id]`;
   - точные версии `mdast-util-from-markdown`, `mdast-util-gfm`, `micromark-extension-gfm`,
     `mdast-util-to-markdown`, `mammoth`, `fflate` и их лицензии (`jszip` и `docx` не берутся,
     развилка 10).
2. **ADR-0025** — пункты ниже.
3. **Спека** — раздел «Решения до реализации» в `.scratch/export-import/spec.md`: что принято
   ADR, что заменено по итогам спайка.

## Где в коде

- Новый `docs/adr/0025-export-import.md`. Образцы формы — `docs/adr/0022-document-attachments.md`,
  `docs/adr/0024-account.md`.
- `.scratch/export-import/spec.md` — «Решения до реализации».
- Сверить по коду (ADR ссылается только на существующее или помечает новое):
  `backend/src/packages/documents/document.controller.ts` (маршруты `/documents`, `/:id`),
  `backend/src/packages/documents/document.service.ts` (`findLive`),
  `backend/src/packages/documents/document.repository.ts` (`findAccessible`),
  `shared/src/packages/documents/libs/enums/documents-api-path.enum.ts`,
  `shared/src/packages/documents/libs/enums/document-validation-rule.enum.ts`,
  `shared/src/packages/attachments/libs/constants/attachment-limit.constant.ts`,
  `backend/src/libs/packages/rate-limiter/rate-limiter.package.ts`,
  `backend/src/libs/packages/attachment-storage/attachment-storage.interface.ts`,
  `backend/src/packages/document-attachments/libs/helpers/sanitize-attachment-name/sanitize-attachment-name.helper.ts`,
  `frontend/src/libs/packages/file-bridge/file-bridge.package.ts`,
  `frontend/src/_pages/document-editor/libs/extensions/document-image.extension.ts`,
  `frontend/src/_pages/document-editor/libs/helpers/build-document-copy.helper.ts`,
  `frontend/src/_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx`
  (`sendAfterLeaving`), `frontend/src/packages/attachments/libs/helpers/upload-attachment.helper.ts`.
- `CLAUDE.md` не меняется: кода ещё нет.

## Что должен решить ADR

1. **Развилка 1, форматы.** A: выгрузка Markdown (GFM), HTML, PDF (печать); импорт Markdown,
   HTML, DOCX. Отвергнуть B (выгрузка DOCX) и C (только Markdown).
2. **Развилка 2, где преобразование.** A: выгрузка — чистые функции `contentToMarkdown` и
   `contentToHtml` в `shared` над JSON (исчерпывающий `switch`); импорт — в браузере, затем
   предварительный проход по DOM (по замечанию критика 1) и `generateJSON` с
   `getDocumentExtensions`. Правила прохода: `<img>` с `data:` или относительным путём внутри
   того же zip — заглушка и запись в список байтов (имя, alt, байты); `<img>` с внешним
   адресом — ссылка через `getLinkHref`, адрес не запрашивается; `div[data-attachment-id]` —
   заглушка и запись, если байты лежат в том же zip в `assets/`, иначе абзац «Image not
   imported: <имя>» («File not imported: <имя>»). Ни один `attachmentId` из файла не попадает
   в новый документ. Отвергнуть B (всё в браузере) и C (всё на бэкенде).
3. **PDF.** A: страница печати `/documents/[id]/print` (`StaticDocumentContent`, `@media print`,
   картинки без `loading="lazy"`, `window.print()` после их загрузки). Отвергнуть B (серверный
   PDF).
4. **Развилка 3, вложения.** Выгрузка — zip с `assets/` (`![alt](assets/<id>-<имя>)`, файл —
   ссылка на `assets/…`), документ без вложений — один файл, отсутствующий на диске файл —
   «File unavailable: <имя>» и строка в `export-report.txt`. Импорт — A: сначала текст с
   заглушками «Importing image: <имя>…», `POST /documents` с `draftId`, загрузка по одной
   через мост с ожиданием `Retry-After`, затем замена заглушек через комнату. Разбиение по
   замечанию критика 2: тикет 06 — только текст, тикет 08 — вложения. Пределы до записи: больше
   100 вложений или 200 MiB — файл отклоняется целиком до `POST /documents`; 409
   `owner-quota` после создания — заглушки и строка в итоге. Отвергнуть B
   (`POST /documents/import`, multipart) и C (импорт как черновик).
5. **Что в документе, если замена заглушек через комнату не прошла** (обрыв, 4411, отказ
   комнаты): спека этого не говорит. ADR решает, какой текст остаётся на месте заглушки и что
   пишет итог; загруженные файлы без ссылки убирает уборщик вложений (ADR-0022, решение 6).
6. **Развилка 4, выгрузка набора.** A: синхронный потоковый zip,
   `GET /documents/export?scope=selection|space|account&format=&ids=&space=`; состав `selection`
   (до 50 id, `BULK_IDS_MAX`, любой читаемый, плоско), `space` (что вызывающий читает, папки —
   подкаталоги), `account` (все свои в любом состоянии: `<Space>/<Folder>/`, корень,
   `Archive/`, `Trash/`; чужие не входят); живое содержимое через `findLive`; имена — заголовок,
   очищенный как `sanitizeAttachmentName`, без зарезервированных имён Windows, повторы —
   « (2)». Отвергнуть B (фоновое задание).
7. **Ограничители выгрузки** (развилка 4; замечание критика 3): одиночная — 60 в минуту на
   пользователя; набор — 10 в час на пользователя через `RateLimiter` (429 с `Retry-After`);
   одновременность — новый счётчик выгрузок в работе, не `RateLimiter`: 1 на пользователя
   (сверх — 409), 4 на процесс (сверх — 503 с постоянным `Retry-After`, например 30 с);
   освобождается в `finally` потока, обрыв клиентом тоже.
8. **Имена маршрутов и коды отказа.** Маршрут одиночной выгрузки (спека его не называет), его
   параметр формата, значения `format` у набора, `code` ответов 409 и 503 (если они есть),
   ответ на документ в корзине у одиночной выгрузки и у `selection` (спека, развилка 5:
   «Документ в корзине выгружается только владельцем и только в `account`»), порядок отказов
   (401, 422, 404, 429, 409, 503).
9. **Развилка 5, кто выгружает.** A: любой читатель, наблюдатель тоже; права — как у
   `findAccessible`. «More options» у не-владельца содержит только «Export». Отвергнуть B.
10. **Точки входа выгрузки набора, которых спека не уточняет.** (а) Таблица Documents даёт
    чекбокс только своим строкам (тикет unified-documents-list/04), а спека говорит, что чужие
    общие документы «можно выгрузить выбором»: получают ли чужие строки чекбокс ради выгрузки.
    (б) У участника чужого пространства в боковой панели нет «…» (тикет spaces/05): откуда он
    запускает выгрузку `space`. (в) Вкладка Trash: выгрузки выбора там нет (документ в корзине
    — только `account`).
11. **Развилка 6, куда ложится импорт.** A: новые документы; на экране своего пространства или
    папки — туда через `POST /documents/move`; не прошедший перенос оставляет документ во «All
    documents» и говорит об этом. До 20 файлов, по одному, у каждого свой `draftId`. Заголовок —
    первый заголовок файла, иначе H1 с именем файла без расширения. Больше 1 MiB JSON или 1,5
    MiB состояния — «This file is too large for one document», без обрезки. Отвергнуть B.
12. **Развилка 7, таблица потерь** — как в спеке, плюс тексты подсказок меню («Markdown:
    underline, highlights, alignment and table layout aren't kept.») и строк итога импорта с
    числами («3 headings became level 3», «2 web images became links»). Что импорт делает с
    GitHub alert (`> [!NOTE]`): спека говорит только о выгрузке alert; ADR решает, читается ли
    он обратно в выноску.
13. **Развилки 8 и 9.** Комментарии, история, присутствие, уведомления — вне эпика; без сети
    выгрузки и импорта нет, в офлайн-списке «Import…» `aria-disabled` с «Not available
    offline».
14. **Развилка 10, библиотеки** — точные версии и лицензии из спайка; итог zip64 и размера
    `mammoth`.
15. **Пределы импорта до разбора** (раздел «Границы и безопасность»): `.md` и `.html` до 5 MiB,
    `.docx` до 25 MiB, `.zip` до 200 MiB; распакованное до 250 MiB и 500 записей, отношение к
    сжатому до 100; пути записей (`..`, абсолютные, `\`, символические ссылки отвергаются).
    Что даёт zip с несколькими файлами Markdown или HTML — один документ или по документу на
    файл — спека не говорит; ADR решает.
16. **Ответы и вызов.** `Content-Disposition: attachment; filename*=UTF-8''…`,
    `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`; CSP внутри
    выгруженного HTML; route handlers выгрузки — только `Sec-Fetch-Site: same-origin` или
    `none`; логи — id, размеры, коды, без заголовков, имён файлов и текста.

## Тесты

Кода в репозитории нет. Проверка: каждая ссылка ADR на файл, интерфейс и маршрут существует
или помечена как новая; ADR не противоречит ADR-0010, 0014, 0020, 0022, 0023, 0024; числа
спайка приложены с командами и кодами выхода.

## Критерии приёмки

- [x] Спайк: потоковый zip `fflate` под Bun прошёл через мост Next и `unzip -t` вернул 0 —
      команда, код выхода и замер памяти записаны в ADR.
  - evidence: commit pass · docs(export-import): spike and ADR-0025 (export-import/01) · - - · b7f4278a219e329dfc5e97fa79a975949053ca76
- [x] Спайк: результат zip64 (65 536 записей и архив больше 4 GiB) записан с командами и
      кодами выхода; если zip64 не работает, ADR называет предел или замену.
  - evidence: commit pass · docs(export-import): spike and ADR-0025 (export-import/01) · - - · b7f4278a219e329dfc5e97fa79a975949053ca76
- [x] Спайк: размер чанка `mammoth` записан по выводу
      `pnpm --filter @driftless/frontend build`, и `mammoth` нет в чанках `/` и `/documents/[id]`.
  - evidence: commit pass · docs(export-import): spike and ADR-0025 (export-import/01) · - - · b7f4278a219e329dfc5e97fa79a975949053ca76
- [x] ADR-0025 принят; каждая развилка 1–10 и каждый пункт выше принят или заменён, замена
      записана, отвергнутые варианты названы.
  - evidence: commit pass · docs(export-import): spike and ADR-0025 (export-import/01) · - - · b7f4278a219e329dfc5e97fa79a975949053ca76
- [x] ADR называет маршрут одиночной выгрузки, значения `format`, коды отказов и их порядок,
      ответ на документ в корзине.
  - evidence: commit pass · docs(export-import): spike and ADR-0025 (export-import/01) · - - · b7f4278a219e329dfc5e97fa79a975949053ca76
- [x] ADR решает открытые пункты 5, 10, 12 (alert) и 15 (zip с несколькими файлами).
  - evidence: commit pass · docs(export-import): spike and ADR-0025 (export-import/01) · - - · b7f4278a219e329dfc5e97fa79a975949053ca76
- [x] `.scratch/export-import/spec.md` («Решения до реализации») отражает принятое.
  - evidence: commit pass · docs(export-import): spike and ADR-0025 (export-import/01) · - - · b7f4278a219e329dfc5e97fa79a975949053ca76

## Вне тикета

- Любой код в `src`, зависимости в `package.json`, `CLAUDE.md` (тикеты 02–09).

## Результат

ADR-0025 принят: `docs/adr/0025-export-import.md` (решения 1–16, спайк с командами и числами, сверка с кодом). Раздел «Решения до реализации» добавлен в `spec.md`. Кода, зависимостей и миграций в PR нет; спайк — вне репозитория, `package.json` и `pnpm-lock.yaml` откачены.

Числа спайка (подробности и команды в ADR):

- Потоковый zip `fflate` через `getFileResponse`, Bun 1.4.4: 1,26 GB и 3,15 GB, HTTP 200, `unzip -tq` код 0; Bun пик 48–57 MiB (холостой 21), Next 229–250 MiB; не растёт с размером (0,5–6 GiB: 45–50 MiB). Браузер (Chromium) скачал 1,2 GiB без ошибки. Обрыв клиента доходит до `cancel`; сбой производителя даёт оборванное скачивание.
- **Находка: Bun 1.3.4 (стоит на машине) не держит противодавление и не отменяет поток при обрыве** (RSS 8,8 GiB на 6 GiB-архиве у медленного клиента; Bun 1.4.0 — 32 MiB). Выгрузка набора требует Bun не ниже 1.4.0 (решение 6).
- zip64: `fflate` читает, но не пишет. Больше 65 535 записей — тихо урезанный список (70 000 → 4 464 в `fflate`, `unzip -t` код 0 читает верно); больше 4 GiB — повреждённый архив (`unzip -t` код 2). Решение: писатель не переступает 65 000 записей и 4000 MiB и пишет остальное в `export-report.txt`; импорту zip64 не нужен, чтение работает (70 001 запись в Node и Chromium; 6 GB в потоковом `Unzip`).
- Zip-бомба: `unzipSync` с `filter` по объявленному размеру; потоковый `Unzip` непригоден (кусок 64 KiB раздул до 67 MB; 5 000 записей — переполнение стека).
- `mammoth` 1.13.0: один чанк 379 565 байт (gzip 113 193), только в загрузочном чанке диалога; в чанках `/`, `/documents/[id]`, `/documents/new`, `/settings` его нет. Лицензии: всё MIT, BSD, ISC; `jszip` внутри `mammoth` — MIT OR GPL, берётся как MIT.
- Правила редактора: `<img>` пропадает, чекбоксы GFM теряются, h4 становится абзацем, alert — цитатой, `div[data-attachment-id]` сохраняет старый id; поэтому проход по DOM обязателен.
- CSP внутри выгруженного HTML работает в Chromium.

Решения по открытым пунктам: 5 — заглушка с самого начала читает «Image not imported: <имя>», замена ищет её по ссылке на элемент, отказ оставляет заглушку, итог называет причину; 10 — чужие строки без чекбокса, чужой документ выгружается из редактора или через пространство, «Export…» в шапке экрана пространства у владельца и участника; 12 — alert читается обратно в выноску; 15 — по документу на каждый `.md`/`.html` zip, до 100 документов за прогон; порядок отказов (номера — порядок кода) 401, 403 Next, 422, 503 `export-unavailable` (только набор), 404, 409 корзина, 409/503 счётчик, 429; `preflight=1` проходит те же шаги; маршруты `GET /documents/:id/export?format=markdown|html` и `GET /documents/export?scope=…`, проверка `preflight=1`.

Проверка Bun ≥ 1.4.0 живёт в `DocumentExportService` (параметр конструктора `bunVersion`, `DocumentExportUnavailableError` → 503), версия записывается в `engines.bun` `backend/package.json`; тикеты 03–09 приведены в соответствие с ADR.

Не проверено (передано тикетам): работа через Hono, `idleTimeout` Bun по умолчанию, весь `pnpm test` под Bun 1.4, Firefox и WebKit, реальные DOCX, открытие архивов проводником Windows и Archive Utility.
