# Выгрузка и импорт документов: форматы, zip, пределы, порядок отказов

Дата: 2026-11-18. Статус: принято (развилки 1–10 спеки — решения владельца 2026-11-18 по рекомендациям спеки; остальные пункты тикета решены по делегированию владельца, подтверждения не требуют).

## Контекст и границы

Это решение тикета `export-import/01`, а не реализованная функция. Оно фиксирует выбор эпика
(`.scratch/export-import/spec.md`), чтобы тикеты 02–09 не решали одни и те же развилки по-разному,
и записывает числа спайка, которых не было ни в спеке, ни у критика. Спека принята владельцем
2026-11-18 вместе с правками критика (`docs/product/critic/export-import-2026-11-18.md`, вердикт
Split; все три замечания приняты: предварительный проход по DOM перед `generateJSON`, импорт
текста отдельно от вложений, счётчик выгрузок в работе вместо `RateLimiter`). Здесь они не
обсуждаются заново, а решаются по существу.

Сегодня документ отдаётся только как JSON в `GET /documents/:id`; маршрута выгрузки, печатной
таблицы стилей, библиотек Markdown, DOCX и zip нет. Новый документ рождается только из Y.Doc
черновика (`POST /documents { state, draftId }`).

Решения владельца 2026-11-18 (не пересматриваются): эпик выбран владельцем; развилки 1–10
спеки приняты по её рекомендациям. Выгрузка DOCX, импорт PDF/ODT/RTF, комментарии, версии,
присутствие, уведомления, работа без сети, скачивание внешних картинок и фоновые задания
остаются вне эпика.

Нумерация решений ниже: 1–5 — форматы, преобразование, PDF, вложения; 6–8 — выгрузка набора,
ограничители, маршруты; 9–10 — кто выгружает и точки входа; 11–13 — импорт, потери, вне эпика;
14–16 — библиотеки, пределы, ответы. Каждое решение называет развилку спеки или пункт тикета
01, который оно закрывает.

## Результаты спайка

Спайк — выброшенный код в `/tmp/spike-ei01-*` (вне репозитория; в PR только документы). Стенд:
macOS arm64 (Darwin 27.2.0), Node 24.15.0, Bun 1.3.4 (стоит на машине) и Bun 1.4.4 (копия
релиза GitHub в `/tmp`, глобальный Bun не менялся), `fflate` 0.8.3, Next 16.2.9 (`next start`),
Chromium 159.0.8154.6 (Playwright), Info-ZIP `zip`/`unzip` 6.00 (Apple). Память — пик `ps -o
rss=` каждые 100 мс (для записи в файл — `/usr/bin/time -l`). Спайк-бэкенд — `Bun.serve` со
`ReadableStream`, который тянет `fflate` `Zip` по `pull` (по куску в 64 KiB; вложения —
`ZipPassThrough`, без сжатия; тексты — `ZipDeflate`); Next отдаёт его через `getFileResponse`
из `file-bridge` (временный route handler `/api/spike-export` в этом worktree, откачен до
коммита).

### Потоковый zip через мост (Bun 1.4.4)

Ключевые команды (скрипты спайка — вне репозитория; `server.mjs` — бэкенд на `Bun.serve`, `measure.sh`
— `curl` с замером `ps -o rss=` каждые 100 мс):

```sh
# бэкенд спайка на Bun 1.4.4 и Next (next start) на 3200 с временным route handler на getFileResponse
PORT=3201 bun server.mjs &
curl -s -o out.zip -H 'Authorization: Bearer x' 'http://127.0.0.1:3201/export?docs=100&bigs=12&mib=100'   # 1 258 309 618 байт
curl -s -o out.zip -H 'Authorization: Bearer x' 'http://127.0.0.1:3201/export?docs=100&bigs=30&mib=100'   # 3 145 748 722 байт
# то же через Next: GET http://127.0.0.1:3200/api/spike-export?docs=100&bigs=12&mib=100 (cookie session=abc)
unzip -tq out.zip; echo "EXIT=$?"                                  # 0
curl --limit-rate 20M -s -o /dev/null … 'docs=100&bigs=…&mib=…'    # медленный клиент
```

Размеры 1 258 309 618 и 3 145 748 722 байт повторены прямым запросом к Bun 1.4.4 на этом
стенде (`docs=100`, `bigs=12` и `bigs=30`, `mib=100`).

| Что                                                                       | Результат                                                                                                     |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Zip 1 258 309 618 байт через Next → `curl` → `unzip -tq`                  | HTTP 200, `unzip` код 0; Bun пик 48,4 MiB (холостой 21), Next пик 229 MiB; 2,5 с                              |
| Zip 3 145 748 722 байт (больше 3 GiB) так же                              | HTTP 200, `unzip` код 0; Bun 57,4 MiB, Next 250,6 MiB; 6,1 с                                                  |
| Напрямую в Bun, быстрый клиент: 0,5 / 1,2 / 3 / 6 GiB (свежий процесс)    | пик 45,2 / 48,0 / 48,5 / 49,8 MiB — не растёт с размером                                                      |
| Медленный клиент (`curl --limit-rate 20M`), напрямую, 6 GiB-архив, 5 с    | Bun пик 37 MiB; через Next: Bun 58 MiB, Next 280 MiB                                                          |
| Скачивание настоящим браузером (Chromium, `download` через мост, 1,2 GiB) | файл 1 258 309 618 байт за 4 с, `download.failure()` — `null`, `unzip -tq` код 0                              |
| Клиент ушёл на 5-й секунде (медленный, 6 GiB-архив) напрямую и через Next | `req.signal` перешёл в `aborted` и сработал `cancel` потока (1641 и 1995 вызовов `pull`)                      |
| Сбой производителя посреди потока (`controller.error`)                    | соединение оборвано (`curl` код 56 напрямую, 18 через Next), файл без центрального каталога: `unzip -t` код 9 |

Через мост ничего не менялось: заголовки ответа `Content-Type`, `Content-Disposition`,
`X-Content-Type-Options`, `Cache-Control` прошли списком `getFileResponse`; 409 с JSON прошёл с
телом; запрос без cookie `session` — собственный 401 моста. Маршрут под `/api/` проходит `proxy.ts`
без правки `matcher` (прокси режет только тело запроса, а выгрузка — GET).

### Находка: Bun 1.3.4 не держит противодавление

Тот же стенд на Bun 1.3.4 (стоит на машине владельца) при быстром клиенте ведёт себя так же
(пик 84–111 MiB на 0,5–6 GiB), но **при медленном клиенте и при обрыве копит всё в памяти**.
`new Response(ReadableStream)` в `Bun.serve` читает источник без оглядки на сокет; ни `cancel`,
ни `req.signal` при обрыве клиента не срабатывают:

- медленный клиент 20 MB/s, 6 GiB-архив: RSS Bun 1,7 → 8,5 GiB за 7 с (весь поток копится);
- обрыв клиента через 1 с: Bun продолжает тянуть поток на 100 % CPU, RSS 7–8 GiB, пока не
  отдаст весь архив в пустоту; лог `cancel` пуст;
- то же для `Bun.file(path).stream()` (так `LocalDiskAttachmentStorage.read` отдаёт файл):
  3 GiB-файл, медленный клиент — RSS 4,6 GiB; `new Response(Bun.file(path))` без `.stream()` —
  31 MiB; `node:http` под Bun — 36 MiB.

Проверка по версиям Bun (поток `ReadableStream` с `highWaterMark` в байтах, клиент 20 MB/s, 4 с,
пик RSS): 1.3.4 — 8850 MiB, 1.3.8 — 8057, 1.3.14 — 1825, **1.4.0 — 32**, 1.4.4 — 26.
Противодавление и `cancel` появились в Bun 1.4.0. Для выгрузки набора это условие (решение 6).

### zip64 и число записей

Команды (`zipfile.mjs <файл> <мелких записей> <больших записей> <MiB каждой>` пишет `fflate` `Zip` в
файл; `readcount.mjs` читает его `unzipSync`):

```sh
bun zipfile.mjs a.zip 65535 0 0;  unzip -tq a.zip; echo "EXIT=$?"   # 65 535 записей
bun zipfile.mjs b.zip 70000 0 0;  unzip -tq b.zip; echo "EXIT=$?"   # 70 000 записей: код 0
node readcount.mjs b.zip                                              # fflate unzipSync entries: 4464
bun zipfile.mjs c.zip 0 5 1024;   unzip -t c.zip;  echo "EXIT=$?"   # 5 записей по 1 GiB: код 2
bun zipfile.mjs d.zip 0 1 4608;   unzip -t d.zip;  echo "EXIT=$?"   # одна запись 4,5 GiB: код 2
zip -0 -q -r e.zip tree/        # Info-ZIP, дерево из 70 001 небольшого файла: пишет zip64 сам, `unzip -tq` код 0
```

Строка с `b.zip` повторена при правке ADR (запись и `unzip -tq` код 0, `fflate` 4 464 записи).

`fflate` 0.8.3 **читает** zip64 и **не пишет** его (в `esm/index.mjs` нет записи zip64
расширений; запись заголовков 32-битная). Что получается при записи `Zip` в файл:

| Архив (записан `fflate`)                    | `unzip -t` (Info-ZIP 6.00)                                | читает `fflate` (`unzipSync`)                                           |
| ------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
| 65 535 записей по 1 байту                   | код 0                                                     | 65 535 (Node); Python — 65 535                                          |
| 70 000 записей (в EOCD записано 4 464)      | код 0 (считает по каталогу, `zipinfo`: 4464)              | **4 464 записи — тихая потеря**; в Chromium тоже 4 464; Python — 70 000 |
| 5 записей по 1 GiB (архив 5 368 709 722 б.) | **код 2**: `bad zipfile offset`, «4294967296 extra bytes» | —                                                                       |
| 1 запись 4,5 GiB (4 831 838 346 б.)         | **код 2**: `bad zipfile offset`, `bad CRC`                | —                                                                       |

Память записи при этом плоская (45 MiB на 5 GiB). Чтение zip64 — другой путь, архивы сделаны
Info-ZIP `zip -0` (он пишет zip64 сам):

| Архив (Info-ZIP)                             | `unzip -tq` | `fflate` в Node                                            | `fflate` в Chromium          |
| -------------------------------------------- | ----------- | ---------------------------------------------------------- | ---------------------------- |
| 70 001 запись (11 108 016 б.)                | код 0       | `unzipSync` — 70 001, 42 мс                                | `unzipSync` — 70 001, 36 мс  |
| 3 записи, 6 000 000 526 б. (2 × 3 GB, zip64) | код 0, 20 с | потоковый `Unzip`: 3 записи, 6 000 000 000 б., пик 141 MiB | то же, 4 с, пик не измерялся |

Вывод: для **импорта** (200 MiB, 500 записей) zip64 не нужен, а чтение zip64 `fflate` умеет.
Для **выгрузки** `fflate` zip64 писать не умеет, и за пределом получаются либо повреждённый
архив (больше 4 GiB), либо тихо урезанный список (больше 65 535 записей). Решение — решение 6.

### Потоковая распаковка и zip-бомба

- Честная запись 300 MiB нулей сжимается до 307 094 байт (отношение 1024). `unzipSync` с
  `filter` по `originalSize` отвергает 100-мегабайтную запись **до** распаковки. Если каталог
  zip врёт (объявлено 100, на деле 100 MiB), `fflate` распаковывает **не больше объявленного**
  (вернул 100 байт, память не выросла): размер из каталога ограничивает выход, но молча
  усекает запись.
- Потоковый `Unzip` с подсчётом байтов остановить точно не может: один кусок входа в 64 KiB
  дал 67 111 735 байт выхода до первого вызова `ondata` (пик процесса 619 MiB). Поэтому для
  пределов используется `unzipSync` с `filter`, а не потоковый.
- Потоковый `Unzip` падает со `RangeError: Maximum call stack size exceeded` на архиве из 5 000
  записей, поданном кусками по 1 MiB (500 и 2 000 записей проходят): он рекурсивен по записям
  одного куска. Ещё одна причина брать `unzipSync` и считать записи до распаковки.
- `fflate` не отдаёт атрибуты записи (`UnzipFileInfo`: `name`, `size`, `originalSize`,
  `compression`), поэтому символическую ссылку (атрибуты Unix в каталоге) он не распознаёт.
  Запись с другим методом сжатия, чем 0 и 8, `unzipSync` бросает (если `filter` вернул `true`).
- Имена: `fflate` ставит флаг UTF-8 (`0x800`); кириллица, иероглифы и эмодзи в путях читаются
  Python `zipfile` без искажений.

### Библиотеки, версии и лицензии

Точные версии (поставлены `npm i --save-exact` во временный каталог, код 0), лицензия из
`package.json` пакета; лицензии всего дерева зависимостей проверены обходом `npm ls --all`.

| Пакет                      | Версия | Лицензия                                                                                                            | Прямые зависимости                                    |
| -------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `fflate`                   | 0.8.3  | MIT                                                                                                                 | нет                                                   |
| `mdast-util-from-markdown` | 2.1.0  | MIT (дерево целиком: 35 пакетов MIT)                                                                                | micromark, `decode-named-character-reference`, … (12) |
| `mdast-util-gfm`           | 3.1.0  | MIT (20 пакетов MIT)                                                                                                | gfm-подпакеты, `mdast-util-to-markdown` (7)           |
| `micromark-extension-gfm`  | 3.0.0  | MIT (19 пакетов MIT)                                                                                                | gfm-подпакеты micromark (8)                           |
| `mdast-util-to-markdown`   | 2.2.3  | MIT (15 пакетов MIT)                                                                                                | `longest-streak`, `zwitch`, … (11)                    |
| `mdast-util-to-hast`       | 13.2.2 | MIT (кроме `@ungap/structured-clone` 1.4.0 — ISC)                                                                   | `@ungap/structured-clone`, `trim-lines`, … (9)        |
| `hast-util-to-html`        | 9.0.7  | MIT (14 пакетов MIT)                                                                                                | `property-information`, `stringify-entities`, … (10)  |
| `mammoth`                  | 1.13.0 | BSD-2-Clause; дерево: MIT, BSD-3-Clause, ISC, `pako` (MIT AND Zlib), **`jszip` 3.10.2 — (MIT OR GPL-3.0-or-later)** | `jszip`, `@xmldom/xmldom`, `lop`, `underscore`, … (8) |

Замечание про `jszip`: спека не берёт его как свою зависимость из-за двойной лицензии, но
`mammoth` тянет его сам. Лицензия `jszip` — «MIT OR GPL-3.0-or-later»: мы пользуемся ею по
выбору как MIT, GPL к нам не переходит. Это условие записано здесь, чтобы тикет 07 не удивился
строке в дереве. `docx` не берётся (выгрузки DOCX нет).

Выбор для «mdast → HTML»: `mdast-util-to-hast` + `hast-util-to-html` (обе MIT, одни авторы с
mdast). Сырой HTML Markdown они по умолчанию не пропускают (`allowDangerousHtml` выключен): в
проверке `<div onclick=…><script>` остался только в `html`-узле mdast, а в выходе HTML его нет.
`hast-util-to-dom` не брали: строка и `DOMParser` проще, и DOM всё равно строит браузер.

### `mammoth` в сборке Next

Команды:

```sh
pnpm --filter @driftless/frontend build; echo "EXIT=$?"                     # до: код 0
pnpm --filter @driftless/frontend add --save-exact mammoth@1.13.0            # временно, откачено
# временная страница app/spike-import/ с import("mammoth") в клиентском компоненте
pnpm --filter @driftless/frontend build; echo "EXIT=$?"                     # после: код 0
wc -c frontend/.next/static/chunks/169il76ahoc3-.js                           # 379 565 байт
# поиск «Corrupted zip» (метка jszip) и «Could not find main document part» (метка mammoth)
# по .next/static/chunks и по манифесту клиентских ссылок страниц `/` и `/documents/[id]`
```

(Имя чанка зависит от сборки; на другой сборке оно будет другим.)

Команда `pnpm --filter @driftless/frontend build` (код 0, около 12 с) в worktree до и после
временного `import("mammoth")` в клиентском компоненте временной страницы `/spike-import`
(зависимость добавлена `pnpm --filter @driftless/frontend add --save-exact mammoth@1.13.0`,
затем `package.json`, `pnpm-lock.yaml` и страница откачены `git checkout`/удалены до коммита).

| Измерение                                                                            | Результат                                                                                                           |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Чанк `mammoth` (вместе с `jszip`)                                                    | один файл `static/chunks/169il76ahoc3-.js`: **379 565 байт** (gzip -9: 113 193; brotli -11: 96 290)                 |
| Всего JS в `.next/static` до / после                                                 | 5 068 436 байт (31 файл) / 5 366 525 байт (35 файлов)                                                               |
| Где чанк упомянут                                                                    | только в загрузочном чанке временной страницы (637 байт, `2ij_q6l1g4dzo.js`)                                        |
| Чанки страниц `/` и `/documents/[id]` (по `page_client-reference-manifest.js`: по 9) | ни один не содержит `mammoth`, `jszip` («Corrupted zip») и ссылки на чанк; то же для `/documents/new` и `/settings` |
| Сборка до подключения                                                                | ни в одном чанке нет «Corrupted zip» (метка `jszip`) и «Could not find main document part» (метка `mammoth`)        |

Браузерная сборка `mammoth` (поле `browser` его `package.json` подменяет `lib/unzip.js` и
`lib/docx/files.js`) собралась Turbopack без правок. Проверка работы: DOCX из 5 частей (заголовок,
жирное, картинка), собранный `fflate` во временном скрипте, в Node (`{ buffer }`, 12 мс) и в
Chromium (`mammoth.browser.min.js`, 405 060 байт, `{ arrayBuffer }`) даёт
`<h1>Title</h1><p><strong>Bold</strong> and plain</p><p><img alt="a picture" src="import-asset:0" /></p>`;
`convertImage` получил `contentType` `image/png`, alt и 70 байт — этого достаточно для списка
байтов прохода по DOM. Реальные файлы Word и Google Docs не проверялись (тикет 07).

### Что делают правила редактора с HTML (проверка замечания критика 1)

Временный тест vitest (jsdom, откачен) отдал `generateJSON(html, getDocumentExtensions("x"))`:

- `<img>` с `https:`, `data:` и относительным адресом — **исчезли** без следа («a b»);
- `div[data-type="image"][data-attachment-id]` — стал узлом `image` с **прежним** `attachmentId`;
- `<blockquote><p>[!NOTE]\nAlert body</p></blockquote>` — цитата с текстом «[!NOTE] Alert body»
  (перевод строки стал пробелом);
- `<h4>` — абзац, заголовок потерян;
- `<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" checked>`
  (так пишет `mdast-util-to-hast`) — обычный маркированный список, **галочка потеряна**.

`generateJSON` берётся из `@tiptap/react` (он реэкспортирует `@tiptap/core`; `@tiptap/core` не
прямая зависимость frontend и из него не резолвится), версия та же 3.31.3, новой зависимости
не нужно.

### CSP внутри выгруженного HTML

Файл `file://` в Chromium 159 с
`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'">`:
картинка `assets/p.png` загрузилась, встроенный `<style>` применился, встроенный скрипт
заблокирован. CSP спеки рабочая. Firefox и WebKit из кэша Playwright не запустились: проверено
только в Chromium.

## Сверка с кодом

Проверено на ветке `export-import/01` (от `main`, `75628f1`). Что есть и на что опираются
решения; всё названное ниже и не помеченное «новое» существует.

- `backend/src/packages/documents/document.controller.ts`: `POST /documents`, `GET /documents`,
  `GET /documents/:id` (`DocumentsApiPath.$ID`, регистрируется после `ROOT`); порядок
  регистрации важен для `/documents/export`.
- `shared/src/packages/documents/libs/enums/documents-api-path.enum.ts`: `ROOT`, `$ID`,
  `ARCHIVE`, `UNARCHIVE`, `TRASH`, `RESTORE`, `MOVE`, `PURGE`, `$ID_SHARING`, … Пути выгрузки
  **новые**.
- `backend/src/packages/documents/document.service.ts` (`find`, строка 658): права и корзина —
  `DocumentRepository.findAccessible` (`readableDocument`/`readableBy`: владелец в любом
  состоянии, участник пока документ не в корзине); живое содержимое — `ILiveDocumentSource.findLive`
  (`documents/libs/interfaces/live-document-source.interface.ts`), реестр комнат.
  `findAccessible` отдаёт `content`, `access`, `space`; выборки по пространству и по
  владельцу без `trashed_at` для выгрузки **новые** (`DocumentRepository`).
- `shared/src/packages/documents/libs/enums/document-validation-rule.enum.ts`: `BULK_IDS_MAX` 50,
  `CONTENT_MAX_BYTES` 1 MiB, `STATE_MAX_LENGTH` 1 572 864 (символов base64), `STATE_MAX_BYTES`.
- `shared/src/packages/attachments/libs/constants/attachment-limit.constant.ts`: файл 25 MiB,
  картинка 10 MiB, `PER_DOCUMENT_COUNT` 100, `PER_DOCUMENT_BYTES` 200 MiB, `PER_OWNER_BYTES`
  2 GiB, `WRITES_PER_MINUTE` 30, `NAME_MAX_BYTES` 255.
- `backend/src/libs/packages/rate-limiter/rate-limiter.package.ts`: `RateLimiter` с `take(key)` и
  `retryAfterSeconds`; **`peek` и счётчик одновременных выгрузок — новые**.
- `backend/src/libs/packages/attachment-storage/attachment-storage.interface.ts`:
  `IAttachmentStorage.read` отдаёт `ReadableStream` (`Bun.file(path).stream()` в
  `LocalDiskAttachmentStorage`); `exists` и `list` есть.
- `backend/src/packages/document-attachments/document-attachment.repository.ts` (`list(documentId)`,
  `find`) и `libs/helpers/sanitize-attachment-name/sanitize-attachment-name.helper.ts`
  (`sanitizeAttachmentName`: NFC, управляющие и bidi-знаки вон, `/` и `\` → `_`, края, 255 байт;
  имён Windows и `<>:"|?*` не знает — для выгрузки правила **новые**).
- `shared/src/packages/documents/libs/helpers/`: `getDocumentAttachmentIds` (id вложений
  содержимого по порядку), `getDocumentTitle`, `getLinkHref`, `sanitizeDocumentContent`;
  `repairDocumentContent`, `documentContentToYXmlFragment`, `checkYjsDocument` в
  `shared/src/packages/collaboration/`. Сериализаторы `contentToMarkdown`/`contentToHtml` **новые**.
- `frontend/src/libs/packages/file-bridge/file-bridge.package.ts`: `getFileResponse` (передаёт
  только перечисленные заголовки, ждёт ответ `DOWNLOAD_HEADERS_TIMEOUT_MS` = 30 с, пропускает
  отказы 400/403/404/409/411/413/422/429/503, `Retry-After` у 429, обрыв клиента отменяет запрос
  к бэкенду). **Ветка 204 для проверки и route handlers выгрузки — новые.**
- `frontend/src/_pages/document-editor/libs/extensions/document-image.extension.ts` (строки
  62, 80–84, 110: `loading="lazy"`, `parseHTML` читает только `div[data-type="image"][data-attachment-id]`);
  `build-document-copy.helper.ts` (образец «JSON → проверенный Y.Doc»);
  `document-save-provider.tsx` (`sendAfterLeaving`, строка 285);
  `frontend/src/packages/attachments/libs/helpers/upload-attachment.helper.ts` (`uploadAttachment`);
  `document-options-menu.tsx` (меню только у владельца); `frontend/src/_pages/share/share.tsx`
  (правило `Sec-Fetch-Site`); `delete-account-section.tsx`; `frontend/src/_pages/documents/libs/components/documents-header/`,
  `documents-selection-bar/`, `space-share-button/`, `libs/components/spaces-nav/`,
  `frontend/src/_pages/offline-documents/`.
- `backend/src/index.ts`: `export default { fetch, port, maxRequestBodySize, websocket }`;
  `idleTimeout` не задан (по умолчанию у Bun 10 секунд).
- `frontend/package.json`: нет ни `fflate`, ни `mammoth`, ни `mdast-*`; `backend/package.json`:
  `@types/bun: latest`, версия Bun нигде не закреплена.

## Решения

### 1. Форматы (развилка 1, вариант A; пункт 1 тикета)

Выгрузка — Markdown (GFM), HTML, PDF через печать; импорт — Markdown, HTML, DOCX (и zip с
Markdown/HTML, решение 15). Отвергнуто: B (плюс выгрузка DOCX: нужен `docx` и своё отображение
каждого узла в OOXML, а HTML открывается в Word) и C (только Markdown: теряет выделения,
выноски, выравнивание, ширины колонок, а DOCX не принять).

### 2. Где идёт преобразование (развилка 2, вариант A; пункт 2 тикета)

**Выгрузка** — чистые функции в `shared` над JSON без DOM: `contentToMarkdown(content,
options)` и `contentToHtml(content, options)` (новые, `shared/src/packages/documents/libs/helpers/`),
обход исчерпывающим `switch` по `DocumentNodeType` и `DocumentMarkType`, как `getDocumentTitle`.
Бэкенд зовёт их напрямую; браузер выгрузку не строит. Markdown пишется своим деревом mdast и
`mdast-util-to-markdown` + `mdast-util-gfm` (экранирование делает библиотека: в проверке `1. `,
`- `, `> `, `# `, `| a |`, `+ `, `===` в начале абзаца и два пробела в конце строки вернулись
абзацем с тем же текстом).

**Импорт** — в браузере. Цепочка: файл → HTML (Markdown: `mdast-util-from-markdown` + gfm →
`mdast-util-to-hast` → `hast-util-to-html`; DOCX: `mammoth`; HTML — как есть) → `DOMParser`
(скрипты не выполняются, ресурсы не грузятся) → **предварительный проход по DOM** → `generateJSON`
с `getDocumentExtensions` (из `@tiptap/react`) → «собрать импортированный документ» по образцу
`buildDocumentCopy` (`repairDocumentContent`, `documentContentValidationSchema`,
`sanitizeDocumentContent`, `documentContentToYXmlFragment`, `checkYjsDocument`,
`documentCreateValidationSchema`).

Правила прохода (спайк подтвердил, что без него теряется всё перечисленное):

1. `<img>` с `data:` или относительным путём внутри того же zip — на абзац-заглушку и запись в
   список байтов (имя, alt, байты; для пути — путь и источник байтов).
2. `<img>` с внешним адресом (`http:`/`https:` и всё прочее) — на ссылку `<a>` с текстом alt
   (или адресом) через `getLinkHref`; адрес не запрашивается.
3. `div[data-attachment-id]` (блок из выгрузки Driftless; байты ищутся в `assets/` рядом с
   файлом по префиксу `<attachmentId>-`) — заглушка и запись, если байты есть; иначе абзац
   «Image not imported: <имя>» («File not imported: <имя>» для файла). Ни один `attachmentId`
   из файла не попадает в новый документ.
4. Заголовки `h4`–`h6` — в `h3` (иначе правила редактора делают абзац); счёт идёт в отчёт.
5. Чек-лист GFM (`input[type=checkbox]` в `li.task-list-item`) — в разметку редактора
   (`ul[data-type="taskList"]` > `li[data-type="taskItem"][data-checked]`); без этого галочка
   пропадает (проверено).
6. `blockquote`, первая строка которого — маркер alert, — в `aside[data-type="callout"]`
   (решение 12).
7. Сырой HTML внутри Markdown не интерпретируется (`mdast-util-to-hast` без
   `allowDangerousHtml`): `html`-узлы отбрасываются и считаются в отчёт («N HTML fragments
   weren't imported»). HTML-файл читается как HTML.
8. Всё, что осталось, читают правила редактора; неизвестное становится абзацем текста.

Отвергнуто: B (всё в браузере: выгрузка набора в 2000 документов шла бы сотнями запросов из
вкладки) и C (всё на бэкенде: нужен DOM-эмулятор под Bun и второй набор правил разбора HTML,
расходящийся с редактором).

### 3. PDF — страница печати (пункт 3 тикета)

`/documents/[id]/print` (новая страница, `frontend/src/app/documents/[id]/print/page.tsx`, запись
в `APP_ROUTE_ACCESS` для вошедших): серверный компонент читает документ как редактор
(`getDocument`, `GET /documents/:id`), рисует `StaticDocumentContent` без редактора, боковой
панели и шапки; `@media print` в `frontend/src/app/globals.css` (поля, строка таблицы не
разрывается, перенос в блоках кода); картинки грузятся сразу — **новый** параметр
`getDocumentExtensions(…, { isImageEager })` для `DocumentImage` (сегодня `loading="lazy"`,
`document-image.extension.ts:62`); `window.print()` зовётся после загрузки всех картинок (событие
`load`/`error` каждой, потолок ожидания 15 с), кнопка «Print» остаётся на странице. Пункт «PDF
(print)» открывает страницу в новой вкладке. Права и корзина — как у одиночной выгрузки
(решение 9): страница — обычный GET страницы под cookie, отдельной проверки `Sec-Fetch-Site`
не требует (как сам редактор). Отвергнуто B (серверный PDF: тяжёлый бинарь в бэкенде,
шрифты, вторая вёрстка).

### 4. Вложения при выгрузке (развилка 3, вариант A; пункт 4 тикета)

Zip с папкой `assets/`: картинка `![alt](assets/<attachmentId>-<имя>)`, файл — ссылка на тот же
путь; в HTML внутри блока `div[data-type="image"][data-attachment-id]` лежит
`<img src="assets/<attachmentId>-<имя>">`, блок файла — `a href`. Берутся вложения, которые
называет содержимое (`getDocumentAttachmentIds`); строка без файла на диске
(`AttachmentStorageError("not-found")` или нет строки) — текст «File unavailable: <имя>» и строка
в `export-report.txt`. Документ без вложений — один файл без zip (одиночная выгрузка). Имена:
решение 6. Отвергнуто: B (data URI раздувает файл на треть и Markdown-редакторы их плохо
держат) и C (ссылки на Driftless работают только с сеансом и ломаются после удаления аккаунта,
когда выгрузка и нужна).

### 5. Вложения при импорте и сбой замены (развилка 3, вариант A; пункты 4 и 5 тикета)

Порядок: Y.Doc, где каждая картинка и файл — абзац-заглушка; `POST /documents` с `draftId`
(`documentCreateAction`; повтор после потерянного ответа безопасен); файлы грузятся по одному
`uploadAttachment` через мост, на 429 ждут `Retry-After` и повторяют тот же файл; затем тот же
Y.Doc подключается к комнате (`collaborationTicketAction`, `createCollaborationConnection`) и
заменяет заглушки узлами `image`/`file`, соединение закрывается на ack — по образцу
`sendAfterLeaving`, общая часть которого выносится из React-провайдера. Разбиение по замечанию
критика 2: тикет 06 — только текст, тикет 08 — вложения.

**Что остаётся на месте заглушки (пункт 5 тикета).** Заглушка с самого создания читает ровно то,
что верно, если замена не состоится: **«Image not imported: <имя>»** («File not imported: <имя>»).
Спека называла «Importing image: <имя>…»: оно стало бы ложью при обрыве, а исправлять его после
обрыва нечем (комнаты нет). Ход загрузки показывает диалог импорта, не документ. Документ только
что создан, у него никого нет, кроме импортирующего. Следствия:

- Замена (тикет 08) — это `delete` абзаца-заглушки и `insert` узла; тот же Y.Doc, поэтому
  заглушка ищется **по ссылке на её `Y.XmlElement`** (родитель и индекс по идентичности), а не
  по тексту: правки в комнате между тем не сбивают поиск. Заглушку, которую успели удалить
  вручную, пропускают.
- Отказ файла (413, 422, 409 `document-limit`/`owner-quota`, 503, исчерпанные 429) оставляет
  заглушку как есть; обрыв соединения, 4411 `generation-changed`, 4403, 4404, 4410 и таймаут ack
  (30 с, как у `sendAfterLeaving`) — тоже. Текст документа не переписывается.
- Итог по файлу пишет причину по каждой картинке («2 of 5 images weren't imported: …»), а при
  сбое самой замены — «The pictures were uploaded but couldn't be placed: open the document
  and add them again» (загруженные файлы без ссылки убирает уборщик вложений через 7 дней,
  ADR-0022, решение 6; их строки до тех пор занимают предел документа, но документ новый и
  повторный импорт даёт другой).
- Перенос в своё пространство — после замены (или после её отказа, в любом случае).

**Пределы до записи.** Число и размер вложений файла известны до создания документа: больше
`AttachmentLimit.PER_DOCUMENT_COUNT` (100) вложений или `PER_DOCUMENT_BYTES` (200 MiB) —
файл отклоняется целиком до `POST /documents` («This file has N attachments; a document holds
up to 100»). Отказ квоты владельца (409 `owner-quota`) после создания — заглушки остаются,
строки в итоге. Отвергнуто: B (`POST /documents/import`, multipart в одной транзакции: потоковый
разбор multipart, временные файлы, обход моста, второй код загрузки вложений) и C (импорт как
черновик `/documents/new` с загрузчиком редактора: не годится для двадцати файлов).

### 6. Выгрузка набора и zip (развилка 4, вариант A; пункты 6 и 7 тикета)

Синхронный потоковый zip. Бэкенд читает документы партиями (`ExportLimit.BATCH_SIZE` = 20
(новое)), пишет zip потоком `fflate` (`Zip`: тексты — `ZipDeflate` уровня 6, вложения —
`ZipPassThrough`; `Content-Length` не известен, ответ chunked), Next отдаёт через
`getFileResponse`. Образец производителя (из спайка): `ReadableStream` с `start` (создаёт `Zip`
и итератор шагов; `ondata` → `controller.enqueue`) и `pull` (один шаг за вызов: прочесть кусок
вложения → `file.push(chunk, last)`), `cancel` останавливает итератор и закрывает открытые потоки
вложений; сбой производителя — `controller.error(error)`, не `close()` (проверено: обрыв
соединения, а не «целый» файл).

**Требование к Bun: не ниже 1.4.0** (спайк, «Находка»): до него стрим-ответ копится в памяти при
медленном клиенте и не получает `cancel`. Где лежит проверка и как её испытывают:

- Константа `EXPORT_MIN_BUN_VERSION` = `"1.4.0"` и чистая функция `isBunVersionSupported(version,
minimum)` (новые, `backend/src/packages/document-export/libs/`): сравниваются числа
  `major.minor.patch`, суффикс после `-` и `+` отбрасывается (`1.4.1-canary.…` годится), строка,
  которую не прочесть, считается неподдерживаемой.
- Проверка — в **новом `DocumentExportService`** (`backend/src/packages/document-export/`), в первом
  операторе методов набора (`exportSet` и `preflightSet`), до любого чтения репозитория. Версию
  сервис получает **параметром конструктора** `bunVersion`, по умолчанию `Bun.version`; тест
  строит сервис с `bunVersion: "1.3.4"` и с `"1.4.0"`, так что путь 503 проверяется на любом Bun.
  Репозиторий в этом тесте — подставной и падает при любом вызове: так видно, что отказ случился
  до чтения документов.
- Ниже минимума метод бросает **новый `DocumentExportUnavailableError`** (доменный класс без
  знания о HTTP; в `shared` его `code` — `DocumentExportErrorCode.EXPORT_UNAVAILABLE`);
  контроллер выгрузки переводит его в 503 `{ code: "export-unavailable", message }` функцией
  `toDocumentExportHttpError` (как `toSpaceHttpError` у пространств). Одиночная выгрузка метод
  набора не вызывает и от версии не зависит (потолок 200 MiB вложений документа).
- Сервис пишет в журнал **один раз при построении** фиксированную строку «Bun < 1.4.0 has no
  streaming backpressure: set export is disabled» (`console.warn`, без данных запроса), а не на
  каждый запрос.
- Как репозиторий записывает требуемую версию: **`engines.bun` = `">=1.4.0"` в
  `backend/package.json`** (в корневом `package.json` Bun не упомянут, это единственное место).
  Тест бэкенда читает его и сверяет с `EXPORT_MIN_BUN_VERSION` (`">=" + константа`), так что
  константа и файл не расходятся. `.bun-version` не вводится: в репозитории нет CI, которому он
  нужен. Решение здесь, исполнение — в тикете 04.
- Тикет 04 первым шагом ставит Bun 1.4.x на свою машину (это настройка машины, не репозитория),
  прогоняет `pnpm test` под ним и пишет требуемую версию в `CLAUDE.md`; без этого тесты набора,
  которые читают медленным клиентом, не проходят. Для запросов выгрузки обработчик снимает
  `idleTimeout` Bun (`server.timeout(request, 0)`, сервер лежит в `context.env`), иначе 10 секунд
  тишины на сокете (клиент не читает) оборвут скачивание — спайк шёл с `idleTimeout: 0` и **эту
  часть не проверял** (тикет 04 меряет).

**Состав.**

- `selection` — до `BULK_IDS_MAX` (50) id, любой читаемый документ (владелец в любом
  состоянии кроме корзины, участник пока не в корзине), плоско в корне архива.
- `space` — документы пространства, которые вызывающий читает (владелец или участник, любое
  пространство, к которому есть доступ, как `GET /documents?space=`): документы корня — в
  корне архива, папки — подкаталоги с именем папки. Корзина не входит ни для кого. Чужое,
  несуществующее пространство и кривой id — 404.
- `account` — **свои** документы в любом состоянии. Расположение: `Trash/` (есть `trashed_at`),
  иначе `Archive/` (есть `archived_at`), иначе `<Space>/<Folder>/`, `<Space>/`, иначе корень;
  `Trash/` и `Archive/` плоские (место теряется, повторы « (2)»). Чужие общие документы не
  входят: это данные их владельцев; их выгружают по одному из редактора или через `space`
  (решение 10; спека говорила «выбором» — заменено).
- Состав читается без блокировок строк и **не атомарен**: каждая партия — свой короткий
  запрос с проверкой доступа (`readableBy`), так что документ, убранный в корзину или
  отозванный посреди выгрузки, в неё не попадёт, а правка комнаты не ждёт выгрузку. Содержимое —
  с ещё не записанными изменениями открытой комнаты (`ILiveDocumentSource.findLive`).

**Имена и устройство архива.** Имя файла — заголовок документа («Untitled» без него),
очищенный как `sanitizeAttachmentName` плюс: `<>:"|?*` и управляющие → `_`, зарезервированные
имена Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1`…`COM9`, `LPT1`…`LPT9`, с расширением и без)
получают префикс `_`, точки и пробелы на краях вон. Новая общая функция в `shared` (бэкенд зовёт
одну реализацию; `sanitizeAttachmentName` остаётся для загрузки). Компонент пути — не больше
120 байт UTF-8; имя вложения в `assets/<attachmentId>-<имя>` — имя не больше 150 байт с
сохранением расширения (иначе `<id>-<имя>` у имени в 255 байт даёт 292 байта, больше предела
файловых систем); повторы в одном каталоге сравниваются без учёта регистра в NFC и получают
« (2)», « (3)» перед расширением. Расширения `.md` и `.html`. Вложения лежат в `assets/` того
каталога, где документ (id в имени исключает повторы). Имя архива: `driftless-selection-<UTC-дата>.zip`,
`<имя пространства>.zip`, `driftless-documents-<UTC-дата>.zip`; одиночной выгрузки с вложениями —
`<имя>.zip`. Имена строит только сервер из очищенных заголовков, никогда из присланного.
`export-report.txt` (UTF-8, строка на случай: `<путь>: File unavailable: <имя>`) кладётся
последним и **только если есть хотя бы одна строка**.

**zip64 и пределы архива (итог спайка).** `fflate` zip64 не пишет, а за 65 535 записями и 4 GiB
получает тихо урезанный список или повреждённый архив. Решение: **писатель считает и не
переступает** `ExportLimit.ZIP_ENTRIES_MAX` = 65 000 записей и `ExportLimit.ZIP_BYTES_MAX` =
4000 MiB (запас до 4 GiB на центральный каталог, не больше 25 MB при 65 000 записей, и отчёт).
Перед добавлением записи он проверяет верхнюю оценку её размера (вложение — `size_bytes` из строки,
текст — число символов документа плюс запас) и, если не помещается, **пропускает запись и все
следующие**, закрывает архив валидным центральным каталогом и пишет в `export-report.txt`
«Not included (the archive limit of 4 GB or 65,000 files was reached): <путь>» по строке на
документ (не больше 1000 строк, остальное «and N more»). Диалог набора предупреждает об этом
заранее. Замена `fflate` (другая библиотека с zip64 записи) отвергнута: единственные кандидаты
(`archiver`, `zip-stream`) завязаны на Node-потоки, у `jszip` лицензия под вопросом и нет
потоков, а свой писатель zip64 — лишняя поверхность ради случая, который квота (2 GiB вложений
на владельца всего) делает редким: `account` упрётся в предел только при многих тысячах крупных
документов. Условие пересмотра — первая жалоба на строку «Not included».

Отвергнуто: B (фоновое задание, zip на диске, уведомление: таблица заданий, хранение и уборка
архивов, новый `NotificationType` — лишнее для одного процесса и 2 GiB на владельца) и запись
zip во временный файл с отдачей `Bun.file` (обходит противодавление Bun 1.3.4, но первый байт
уходит после сборки всего архива, а ответ обязан начаться в пределах 30 секунд моста).

### 7. Ограничители и порядок отказов (развилка 4; пункты 7 и 8 тикета)

- Одиночная выгрузка: 60 в минуту на пользователя, `RateLimiter` (`retryAfterSeconds` = 1).
- Набор: 10 в час на пользователя, `RateLimiter` (`Retry-After` = 360).
- Одновременность — **новый счётчик выгрузок в работе** (`backend/src/libs/packages/concurrency-limiter/`,
  не `RateLimiter`: корзина токенов не возвращает токен в конце потока, замечание критика 3):
  `tryAcquire(userId)` возвращает освобождение или причину отказа. На пользователя 1 (сверх —
  409 `export-in-progress`), на процесс 4 (сверх — 503 `export-busy` с постоянным
  `Retry-After: 30`, не выводимым из корзины). Занимается до первого байта ответа,
  освобождается **один раз** (идемпотентная функция) в `finally` производителя, в `cancel`
  потока и по `req.signal` (конец, ошибка, обрыв клиента; на Bun ≥ 1.4.0 `cancel` и `signal`
  срабатывают — проверено). Считаются только наборы; одиночная выгрузка (потолок 200 MiB
  вложений, 60 в минуту) в счётчик не входит — тикет 03 меряет и при необходимости расширит.
  Тесты: конец, ошибка, обрыв.
- `RateLimiter.peek(key)` (новый метод: сколько токенов, без траты) нужен проверке (решение 8).

**Порядок отказов** (заменяет «401, 422, 404, 429, 409, 503» тикета: 429 уходит в конец, чтобы
запрос, который не запустится, не тратил токен часа — повтор после 409 не должен сжигать десять
попыток; близко к ADR-0022 «доступ, затем ограничитель»):

1. 401 — нет сеанса (`sessionPlugin`; у route handler Next — собственный 401 без перенаправления).
2. 403 — только route handler Next: `Sec-Fetch-Site` не `same-origin` и не `none` (или заголовка
   нет), запрос к бэкенду не уходит.
3. 422 `{ message: "Invalid export query" }` — запрос не проходит `z.strictObject`
   (формат, область, id, повторный ключ, чужой ключ).
4. 503 `{ code: "export-unavailable" }` — **только набор** (`selection`, `space`, `account`) на Bun
   ниже 1.4.0 (решение 6). Стоит до 404 намеренно: проверка не зависит от документов и первой
   строкой сервиса не даёт никаких сведений о них; на одиночную выгрузку не действует.
5. 404 `Document not found` / `Space not found` — любой id без доступа, чужой, несуществующий,
   кривой; для набора **весь запрос**, как у `POST /documents/move`.
6. 409 `{ code: "document-in-trash" }` — документ в корзине у его владельца в `selection` и в
   одиночной выгрузке (участнику корзина — 404, пункт 5). Порядок внутри набора: сначала любой
   404, потом 409 (как у `POST /documents/move`).
7. 409 `{ code: "export-in-progress" }` и 503 `{ code: "export-busy" }` — счётчик (пользователь,
   потом процесс); у проверки (`preflight`) только смотрят, не занимая.
8. 429 `{ message }` с `Retry-After` — ограничитель часа или минуты; токен тратится здесь, после
   занятия счётчика (отказ ограничителя освобождает его); у проверки (`preflight`) токен только
   смотрят, не тратя.

Нумерация — это порядок, которым идёт код: контроллер проверяет шаги 1–3 (сеанс, схема), сервис
набора — шаг 4 первым оператором, затем 5–8. **Проверка `preflight=1` проходит те же шаги 1–8 и
отвечает тем же отказом на каждом, в том числе 503 `export-unavailable` (шаг 4) и 429 (шаг 8)**;
не отказав ни на одном, она отвечает 204.

Коды — **новый** `DocumentExportErrorCode` в `shared` (`document-in-trash`, `export-in-progress`,
`export-busy`, `export-unavailable`; 429, 404, 422 без `code`, как у вложений и комментариев).
Они проходят мост без изменений списка `PASSED_ON_STATUSES` (404, 409, 422, 429, 503 уже в нём).

### 8. Маршруты, значения параметров, заголовки (пункт 8 тикета)

Все маршруты — `GET` (скачивание — навигация браузера; побочных эффектов в смысле данных нет).

- **Одиночная выгрузка (бэкенд, новое имя):** `GET /documents/:id/export?format=markdown|html`
  (`DocumentsApiPath.$ID_EXPORT` = `"/:id/export"`). Ответ: один файл или zip по составу (решение 4).
- **Набор (бэкенд):** `GET /documents/export?scope=selection|space|account&format=markdown|html&ids=<uuid>,<uuid>…&space=<uuid>`
  (`DocumentsApiPath.EXPORT` = `"/export"`, **регистрируется до** `DocumentsApiPath.$ID`, иначе
  `export` читается как id и даёт 404). `scope=selection` требует `ids` (1–50 строчных UUID
  через запятую, без повторов), `scope=space` требует `space`, `scope=account` не берёт ни
  того, ни другого; лишний или повторный ключ — 422.
- **Значения `format`** (константа `DocumentExportFormat`: `markdown`, `html`; значения
  запроса, не расширения). PDF — не формат бэкенда.
- **Route handlers Next (новые):** `GET /api/documents/[documentId]/export?format=` и
  `GET /api/documents/export?…` (тот же набор параметров), на `getFileResponse`; запись
  `proxy.ts` не нужна (GET без тела, проверено на временном маршруте). Идентификатор —
  UUID (404 без запроса к бэкенду).
- **Проверка перед скачиванием (`preflight=1`)** на обоих маршрутах: запрос проходит все шаги
  1–8 решения 7, **ничего не занимая и не тратя** (`RateLimiter.peek`,
  `ConcurrencyLimiter.canAcquire`), и отвечает 204 без тела вместо потока (и теми же отказами,
  включая 503 `export-unavailable`). Нужна, потому что навигация на маршрут с отказом (JSON 409/429/503) показала бы
  голый JSON или «Failed — server problem» вместо причины. Диалог и пункт меню: `fetch(url +
"&preflight=1")` → при 204 создаётся `<a href=url download>` и нажимается; при отказе причина
  показывается в диалоге. Гонка между проверкой и скачиванием (другая выгрузка успела занять
  место) даёт неудачное скачивание — редкий случай, принят. `getFileResponse` получает ветку 204
  (сегодня успех — только 200 и 304).
- **Заголовки ответа:** `Content-Type` `application/zip`, `text/markdown; charset=utf-8`,
  `text/html; charset=utf-8`; `Content-Disposition: attachment; filename*=UTF-8''<имя>`;
  `X-Content-Type-Options: nosniff`; `Cache-Control: private, no-store`; у HTML ещё
  `Content-Security-Policy: default-src 'none'; sandbox`. Список заголовков для моста —
  по образцу `DOWNLOAD_HEADERS` вложений, но `Cache-Control` берётся от бэкенда, а `ETag` нет.

### 9. Кто выгружает и корзина (развилка 5, вариант A; пункт 9 тикета)

Любой читатель, наблюдатель тоже; права — как у `findAccessible`. Выгрузка не открывает того,
чего нет в чтении: наблюдатель уже видит весь текст и скачивает вложения. «More options» у
не-владельца открывается и содержит только «Export»; у владельца «Export» стоит перед Archive.
Архив не мешает. Отвергнуто B (только владелец и редактор: не защищает, текст копируется, но
мешает).

Корзина: документ в корзине выгружается **только владельцем и только в `account`**.
Одиночная выгрузка, `selection` и страница печати: участнику 404 (как читать нечего), владельцу
409 `document-in-trash` (подсказка «Restore it first, or export all documents»). Вкладка Trash
выгрузки выбора не имеет. «More options» самого документа в корзине не рисуется (там только
крошки), «Export» там не показывается.

### 10. Точки входа набора (пункт 10 тикета)

- **(а) Чужие общие документы и чекбокс.** Чужие строки таблицы **чекбокса не получают**: ADR-0013
  и тикет `unified-documents-list/04` остаются как есть (выбор, действия и «Select all»
  считают только свои строки). Чужой документ выгружается по одному из редактора («Export» у
  любого читателя, решение 9) и пространством (б). API `selection` принимает любой читаемый
  документ — это права, а не интерфейс; интерфейсом выбора пользуются только свои строки (и
  вкладка Archive). Спека («их можно выгрузить выбором») **заменена**.
- **(б) Пространство и его участник.** Кнопка «Export…» в шапке экрана пространства
  (`/?space=<id>`, рядом с «Share» владельца, `SpaceShareButton`) у **владельца и участника**
  (у участника рядом с «Shared by <owner>, can view/can edit»); в «…» пространства владельца
  в боковой панели — тоже пункт «Export». «…» у участника не появляется (spaces/05 не
  меняется).
- **(в) Вкладка Trash** — выгрузки выбора нет; выгрузка «All documents» в панели выбора и на
  Archive — для своих строк.
- Остальные: `/settings`, раздел «Export all documents» (`scope=account`, формат
  Markdown/HTML); диалог удаления аккаунта — ссылка «Download your documents first» на тот же
  диалог выгрузки (удаление по-прежнему сразу, ADR-0024, решение 11).
- Диалог «Export…»: выбор формата, подсказка о потерях (решение 12), «Download» →
  проверка (решение 8) → скачивание; пока проверка идёт, кнопка `aria-disabled`; 404, 409, 422,
  429 (с `Retry-After`) и 503 показываются сообщением с причиной в `role="alert"`.
- Состояние «Export» в офлайн-списке и офлайн-странице документа — не рисуется (решение 13).

### 11. Куда ложится импорт (развилка 6, вариант A; пункт 11 тикета)

Новые документы пользователя; на экране своего пространства или папки созданный документ
переносится туда `documentsMoveAction` (`POST /documents/move`, только владелец, свои
пространства, предел `SpaceRule.DOCUMENTS_MAX` 2000); не прошедший перенос оставляет документ
во «All documents» и говорит об этом в итоге. Участник чужого пространства «Import…» на его
экране не видит. До 20 выбранных файлов за раз, по одному последовательно, у каждого документа
свой `draftId` (`crypto.randomUUID()`, на повтор после неизвестного исхода тот же). Заголовок —
первый заголовок файла, иначе первым блоком встаёт H1 с именем файла без расширения (как «Copy
of …» у `buildDocumentCopy`). Больше `CONTENT_MAX_BYTES` (1 MiB) JSON или `STATE_MAX_LENGTH`
(1,5 MiB base64) состояния — «This file is too large for one document», ничего не обрезается.
Локальная копия (ADR-0014) для импорта не создаётся: импорт — не страница редактора; при отказе
создания файл остаётся у пользователя, итог говорит «not created». Отвергнуто B (поле места в
`POST /documents`: меняет строгую схему создания и порядок выкладки).

### 12. Таблица потерь, тексты и GitHub alert (развилка 7; пункт 12 тикета)

Таблица потерь — как в спеке (подчёркнутый, выделение цветом и выравнивание теряются в
Markdown; выноска — alert; таблица в Markdown теряет объединение, ширины и «без заголовка»;
тип нумерации списка теряется; HTML и PDF сохраняют; чек-лист, язык кода и разделитель
сохраняются везде). HTML пишется в разметке `renderHTML`, с встроенным `<style>`; импорт своего
HTML даёт тот же текст и структуру, а вложения — новые id.

**Выноска ⇄ alert.** Выгрузка: `info` → `> [!NOTE]`, `warning` → `> [!WARNING]`. **Импорт читает
alert обратно в выноску**: `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]` → `info`, `[!WARNING]`,
`[!CAUTION]` → `warning`; маркер ищется в начале первой строки первого абзаца без учёта
регистра, строка маркера вырезается, пустая выноска получает пустой абзац. Блоки внутри alert,
которых выноска не держит (заголовок, код, таблица, цитата), правила редактора выносят следом
за выноской (это поведение ProseMirror; тикет 05 тестирует). Обратная несовместимость: чужой
Markdown с цитатой, начинающейся «[!NOTE]», станет выноской — это ожидание GitHub.

**Тексты (английский интерфейс).**

- Подсказки пунктов меню выгрузки (одна строка): «Markdown (.md)» — «Underline, highlights,
  alignment and table layout aren't kept.»; «HTML (.html)» — «Keeps formatting. A document with
  pictures or files downloads as a .zip.»; «PDF (print)» — «Opens the print dialog; choose Save
  as PDF.». Диалог набора — те же строки и «Archives are limited to 4 GB and 65,000 files;
  anything that doesn't fit is listed in export-report.txt.».
- Подсказка в диалоге импорта: «Word: fonts, colours, headers and footers, comments and tracked
  changes aren't kept. Markdown: HTML inside isn't imported. Pictures are uploaded as files.».
- Строки итога импорта (единственное и множественное число, числа только если событие было):
  «N heading(s) became level 3», «N web image(s) became links», «N image(s) not imported»,
  «N file(s) not imported», «N HTML fragment(s) weren't imported», «N link(s) with an unsupported
  address became text», «N image(s) uploaded». Для файла: «created», «created with changes: …»,
  «not created: <причина>». Окончательный список строк и их тесты — тикеты 05–08.

### 13. Комментарии, версии, присутствие, без сети (развилки 8 и 9; пункт 13 тикета)

Комментарии, версии истории, присутствие и уведомления не выгружаются и не импортируются;
новых типов `NotificationType` эпик не добавляет (выгрузка синхронна). Выгрузка версии из
предпросмотра — отдельная правка позже. Без сети выгрузки и импорта нет: снимок ADR-0023 даёт
текст без вложений. В офлайн-списке «Import…» нарисован `aria-disabled` с `title` «Not available
offline», как поиск и фильтр; «Export» на офлайн-странице документа не рисуется.

### 14. Библиотеки (развилка 10; пункт 14 тикета)

Версии из спайка, закрепляются **точно**, как Tiptap:

- `shared`: `mdast-util-to-markdown` 2.2.3, `mdast-util-gfm` 3.1.0 (запись Markdown на бэкенде и
  в `shared`, где уже `yjs` и `zod`).
- `backend`: `fflate` 0.8.3.
- `frontend`: `fflate` 0.8.3 (распаковка), `mdast-util-from-markdown` 2.1.0, `mdast-util-gfm`
  3.1.0, `micromark-extension-gfm` 3.0.0, `mdast-util-to-hast` 13.2.2, `hast-util-to-html`
  9.0.7, `mammoth` 1.13.0 (загружается только диалогом импорта через `import()`; отдельный
  чанк 379 565 байт, в чанках `/` и `/documents/[id]` его нет — спайк).
- Не берём: `@tiptap/static-renderer/pm/markdown` (схема из frontend недоступна бэкенду), `jszip`
  как свою зависимость (двойная лицензия; приходит внутри `mammoth` под MIT), `docx`,
  `hast-util-to-dom`.

Лицензии — MIT, BSD-2-Clause и ISC, `pako` MIT AND Zlib; GPL не используется (решение по
`jszip` выше). Итог zip64 и размера `mammoth` — в «Результатах спайка» и решении 6.

### 15. Пределы импорта и zip (раздел «Границы и безопасность» спеки; пункт 15 тикета)

Пределы **до** разбора (отказ — файл «not created», ничего не создано):

- до 20 выбранных файлов (больше — отказ до чтения); `.md`, `.markdown`, `.html`, `.htm` до
  5 MiB, `.docx` до 25 MiB, `.zip` до 200 MiB по `File.size`;
- zip: до 500 записей, распакованное до 250 MiB, отношение объявленного распакованного к
  сжатому до 100 на запись, запись `.md`/`.html` распакованная до 5 MiB, картинка до
  `AttachmentLimit.IMAGE_MAX_BYTES`, прочее до `FILE_MAX_BYTES`.

**Как читается zip** (по спайку): `unzipSync` двумя проходами. Первый — с `filter`, который
всегда возвращает `false` и только собирает каталог (имя, `size`, `originalSize`, метод) без
распаковки: проверка числа записей, имён, объявленных размеров и отношения. Второй — тот же
`unzipSync` с `filter` по выбранным записям. Объявленный размер каталога **ограничивает выход**
(лжец усекает свою запись, а не память — проверено), потоковый `Unzip` не используется
(кусок входа раздувается на десятки MiB до проверки и падает по стеку на тысячах записей).
Метод сжатия не 0 и не 8, шифрование и ошибка распаковки — «This archive can't be read»
(целиком). Зашифрованные и повреждённые архивы так же отклоняются целиком.

**Пути.** Имя записи нормализуется как POSIX; `..` в именах записей, абсолютные пути
(начинаются с `/` или буквой диска `C:`), `\` в имени и NUL — **весь архив** отклоняется
(«This archive has an unsafe path»), всё-или-ничего до создания документов: честные
архиваторы таких не пишут. Каталоги (`/` на конце), `__MACOSX/` и `.DS_Store` молча
игнорируются. Символические ссылки `fflate` не распознаёт (нет атрибутов), запись читается как
обычный файл с текстом пути — безвредно: ничего не распаковывается на файловую систему и ссылка
нигде не разыменовывается; из спеки пункт «символические ссылки отвергаются» **заменён**
этим. Ссылка на картинку в Markdown и HTML нормализуется от каталога файла внутри архива; результат,
выходящий за корень архива, считается ненайденным (запись списка без байт, «Image not
imported»).

**Что даёт zip с несколькими файлами.** **По документу на каждый файл `.md`, `.markdown`,
`.html`, `.htm`**, в любой вложенности; пространства и папки из структуры архива не создаются
(документы ложатся по решению 11). Остальные записи (картинки — по ссылкам, прочее — ни на что
не нужно) пропускаются; число пропущенных пишет итог: «N files in the archive were skipped».
`.docx` внутри zip не читается. Лимит прогона — `ImportLimit.DOCUMENTS_MAX` = 100 документов
всего (20 файлов выбора, zip считается своим числом файлов); zip, из которого вышло бы больше,
отклоняется целиком («This archive holds N documents; up to 100 can be imported at a time»).
Один и тот же `foo.md` и `foo.html` в архиве — два документа.

### 16. Ответы, вызов, журналы (раздел «Границы и безопасность»; пункт 16 тикета)

- Заголовки ответа выгрузки — решение 8; в HTML внутри файла
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'">`
  (проверено в Chromium из `file://`); скриптов нет и быть не может; текст экранируется,
  ссылки — через `getLinkHref`.
- Route handlers выгрузки принимают только `Sec-Fetch-Site: same-origin` или `none` (как
  `share.tsx`), иначе 403 `{ message }` без запроса к бэкенду; заголовка нет — тоже 403 (в
  отличие от `/share`, где приглашение, здесь отказ). Сеанс проверяется на каждом запросе;
  документ без доступа — 404.
- Журналы: id, размеры, коды отказов, никогда заголовок, имя файла, текст и содержимое
  `export-report.txt`; ошибки — через `toSafeLogEntry`.
- Нагрузка: импорт ничего не добавляет бэкенду сверх `POST /documents` и загрузок вложений с их
  ограничителями. Выгрузка набора держит соединение и читает партиями без блокировок строк;
  тикет 04 меряет (`bench:document-export`: 2000 документов, время, память, запись комнаты).

## Что новое (названо в ADR, сегодня не существует)

- shared: `DocumentExportFormat`, `DocumentExportScope`, `DocumentExportErrorCode`,
  `ExportLimit` (60 в минуту, 10 в час, 1/4 одновременно, 30 с, 65 000, 4000 MiB, партия 20, имена),
  `ImportLimit`; `DocumentsApiPath.EXPORT`, `$ID_EXPORT`; `contentToMarkdown`, `contentToHtml`,
  функция имён выгрузки, сборка `export-report.txt`.
- backend: пакет выгрузки (сервис, контроллер, репозиторные запросы по месту и по владельцу),
  `ConcurrencyLimiter` (`backend/src/libs/packages/concurrency-limiter/`: `tryAcquire`,
  `canAcquire` — проверка без занятия для `preflight`), `RateLimiter.peek`, `DocumentExportService`
  (параметр конструктора `bunVersion`), `DocumentExportUnavailableError`,
  `toDocumentExportHttpError`, `EXPORT_MIN_BUN_VERSION`, `isBunVersionSupported`, `engines.bun` в
  `backend/package.json`, `fflate` в зависимостях.
- frontend: `app/api/documents/export/route.ts`, `app/api/documents/[documentId]/export/route.ts`,
  `app/documents/[id]/print/page.tsx`, ветка 204 в `getFileResponse`, `isImageEager` в
  `DocumentImage`, диалоги выгрузки и импорта, слой разбора импорта, `generateJSON` из
  `@tiptap/react`.
- Новых таблиц и миграций нет.

## Отвергнуто целиком

- Выгрузка DOCX, серверный PDF, фоновые задания, `POST /documents/import` (multipart),
  импорт как черновик, запись zip во временный файл, собственный писатель zip64, замена `fflate`,
  скачивание внешних картинок, запись и чтение комментариев и версий.
- Чекбокс у чужих строк таблицы ради выгрузки (решение 10).
- Тексты «Importing image: <имя>…» в документе (решение 5).

## Влияние на прежние ADR

Прежние ADR не переписываются и не противоречат; отметки «Уточнено ADR-0025» не нужны.

- ADR-0010: документ меняется только через комнату — импорт создаёт его `POST /documents` и
  дописывает узлы в комнату тем же Y.Doc; выгрузка читает через `findLive`.
- ADR-0011: корзина и архив — решения 6 и 9; ADR-0013: строки чужих документов без
  чекбокса — решение 10.
- ADR-0014: `draftId` идемпотентен, локальной копии у импорта нет (решение 11).
- ADR-0020: выгрузка пространства читателем и перенос владельцем (решения 6 и 10); ADR-0022:
  `IAttachmentStorage.read`, мост, пределы вложений и уборщик без изменений (решения 4–6);
  ADR-0023: «Import…» выключен офлайн (решение 13); ADR-0024: ссылка в диалоге удаления,
  удаление по-прежнему сразу (решение 10).

## Последствия

- Для выгрузки наборов нужен Bun не ниже 1.4.0; на машине владельца сегодня 1.3.4. Тикет 04
  первым шагом ставит Bun 1.4.x, прогоняет `pnpm test` под ним (не проверено здесь), вводит
  `engines.bun`, `isBunVersionSupported`, `bunVersion` в конструкторе и 503 `export-unavailable`
  (решение 6) и пишет версию в `CLAUDE.md`.
- Архив выгрузки с очень большим составом может не вместить всё: честный отчёт внутри, а не
  повреждённый zip.
- **Правки спеки и тикетов, сделанные в этом PR** (тексты тикетов приведены в соответствие с
  ADR; номера — решения ADR): спека, раздел «Решения до реализации»; тикет 03 (порядок отказов,
  `preflight=1`, ветка 204 в `getFileResponse`, одиночная выгрузка не зависит от версии Bun,
  решения 7–9); тикет 04 (Bun 1.4.x и `engines.bun`, 503 `export-unavailable`, `preflight=1` для
  набора, `ConcurrencyLimiter.canAcquire`, «Export…» у участника пространства, чужие строки без
  чекбокса, решения 6–8, 10); тикеты 05, 06, 08 («Image not imported» вместо «Importing
  image…», решения 2 и 5); тикет 07 (символические ссылки, один документ на файл, `unzipSync`
  в два прохода, решения 14–15); тикет 09 (проверка `preflight`, 503 `export-unavailable` на
  Bun ниже 1.4.0, новый порядок отказов).
- `preflight=1` и ветка 204 в `getFileResponse` **расширяют** тикеты 03, 04 и 09: 03 делает
  параметр и ветку на маршруте одиночной выгрузки, 04 — на маршруте набора и в диалогах, 09 их
  проверяет процессным тестом и браузером.

## Открытые вопросы

Нет: пункты тикета, оставленные спекой, решены выше. Не проверено спайком и передано тикетам:
работа через Hono (спайк шёл прямо на `Bun.serve`), `idleTimeout` Bun по умолчанию, Bun 1.4.x
со всем набором `pnpm test` репозитория, Firefox и WebKit (CSP, скачивание), реальные DOCX из
Word и Google Docs, открытие архивов выгрузки проводником Windows и Archive Utility macOS, медленная
настоящая сеть вместо `curl --limit-rate`.

## Условия пересмотра

- Жалоба на «Not included» в `export-report.txt` — тогда писатель zip64 (или замена `fflate`).
- Чанк `mammoth` вырос за 500 KB или `jszip` сменил лицензию.
- Bun вернул регрессию противодавления или изменил `cancel` при обрыве.
- Появление брони «prevent download» у владельца документа (решение 9 пересматривается).
