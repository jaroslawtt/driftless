# 01 — Спайк алгоритма сравнения и ADR-0027: сравнение версий документа (docs)

Type: task
Status: done 2026-11-20T17:38Z
PR: #253
Blocked by: —
Source: ../spec.md (решения 1–8; разделы «Вне эпика», «Связи с другими эпиками», «Риски», «Тикеты и порядок»); docs/product/critic/version-diff-2026-11-20.md

## Суть

Сравнение версий сегодня — два статичных рендера рядом без разметки отличий
(`document-version-preview.tsx:135`, ADR-0017, решение 7). Прежде чем писать код, прототипом
измерить, во что обойдётся сравнение по блокам и словам на большом документе, и записать решения
эпика в ADR-0027. Код продукта тикет не меняет: прототип живёт в `.scratch/version-diff/` или
во временном скрипте и в PR не входит (цифры — в ADR).

## Срез работ

1. Прототип `diffDocumentContent(before, after)` над Tiptap JSON двух версий: блоки по LCS
   хешей (список — по пунктам, таблица — по строкам и ячейкам, код — по строкам), затем слова
   внутри сопоставленных изменённых текстовых блоков.
2. Замер на документе 955 KB (стенд `bench:document-history` / `bench:document-restore`) в Node
   и в headless Chromium: правка в одно слово, 10 % блоков изменено, почти всё изменено,
   перестановка разделов. Медиана и p95.
3. Сравнить свою реализацию LCS/Myers в `shared` с `diff` (jsdiff, сейчас только транзитивно,
   `pnpm-lock.yaml:3538`) по скорости, размеру бандла и пригодности для блоков;
   `prosemirror-changeset` отвергнуть с причиной (нужны шаги ProseMirror).
4. Проверить, собирает ли production-сборка Next 16 Web Worker, который импортирует исходники
   `shared` через `@shared/*` (критик, «что не может знать»), если замер требует Worker.
5. ADR-0027 (`docs/adr/0027-version-diff.md`, по-русски, как ADR-0017–0026):
   - уровни сравнения и правила сопоставления блоков, повторы одинаковых блоков;
   - модель результата (что получает рендер: блоки с видом `equal` / `insert` / `delete` /
     `modify`, куски текста, «Formatting changed»), все 20 типов узлов;
   - библиотека и её точная версия, если выбрана;
   - бюджет времени и предел работы (произведение длин LCS), поведение сверх предела
     («Too many changes to show word by word»), Worker или главный поток;
   - вид: `<ins>` / `<del>`, маркеры «+» / «−», двойные линии, рамка в forced colours, скрытый
     текст, токены `diff-insert` / `diff-delete` (решение 3 спеки, замечание критика 2);
   - направление (раньше → позже), три входа (две версии, текущий документ из Y.Doc страницы,
     предыдущая версия запросом `before=`; замечание критика 1);
   - уточнение решения 7 ADR-0017 (ссылка, сам ADR-0017 не правится).
6. Номер ADR зарезервировать до записи (правило проекта для номеров ADR).

## Где в коде

- `frontend/src/_pages/document-editor/libs/components/document-version-preview/document-version-preview.tsx`
  (`:46` расширения просмотра, `:149` кандидаты, `:178` «Compare with»).
- `frontend/src/_pages/document-editor/libs/hooks/use-document-version-history.hook.ts` (`:104–106`, `:268`).
- `shared/src/packages/documents/libs/enums/document-node-type.enum.ts`, `document-mark-type.enum.ts`,
  `libs/validation-schemas/document-content.validation-schema.ts`.
- Образцы обхода: `get-document-search-text.helper.ts`, `content-to-markdown/`.
- `backend/src/scripts/` (бенчмарки истории — источник большого документа).
- `docs/adr/0017-document-version-history.md`, решение 7.

## Тесты

Тестов продукта нет: тикет пишет ADR. Прототип проверяется своими примерами в скрипте замера.

## Критерии приёмки

- [x] ADR-0027 записан и ссылается на спеку, отзыв критика и решение 7 ADR-0017.
  - evidence: commit pass · docs(version-diff): ADR-0027 version diff algorithm, result model, work limit, markup (version-diff/01) · - - · 24d06e41b29626379a4772df1cedb064416fc9e7
- [x] В ADR цифры замера на 955 KB (медиана и p95, Node и Chromium) и выбранный бюджет.
  - evidence: commit pass · docs(version-diff): ADR-0027 version diff algorithm, result model, work limit, markup (version-diff/01) · - - · 24d06e41b29626379a4772df1cedb064416fc9e7
- [x] ADR решает библиотеку, Worker или главный поток и предел работы, с причинами.
  - evidence: commit pass · docs(version-diff): ADR-0027 version diff algorithm, result model, work limit, markup (version-diff/01) · - - · 24d06e41b29626379a4772df1cedb064416fc9e7
- [x] ADR описывает модель результата для всех 20 типов узлов и вид разметки, отличимый от меток документа.
  - evidence: commit pass · docs(version-diff): ADR-0027 version diff algorithm, result model, work limit, markup (version-diff/01) · - - · 24d06e41b29626379a4772df1cedb064416fc9e7

## Проверка

- `node scripts/check-handoff.mjs` (если менялся `HANDOFF.md`) — exit 0.
- `pnpm lint` — exit 0 (Prettier над markdown).

## Вне тикета

- Код в `shared` и `frontend` (тикеты 02–04).

## Результат

ADR-0027 (`docs/adr/0027-version-diff.md`) записан. Код продукта не менялся, миграции нет; прототип
и скрипт замера остались вне репозитория (цифры — в ADR).

- **Замер** на документе генератора `bench:document-history` (7300 абзацев, 947 916 байт JSON) и на
  смешанном документе 956 852 байт (заголовки, списки, таблицы, код, цитаты), Node 24.15.0 и headless
  Chromium 159, медиана и p95 по 15 прогонам. Своё сравнение (LCS блоков по хешам, затем слова): правка в
  одно слово 12 мс (Node) / 8 мс (Chromium), 10 % блоков 25 / 20, почти всё изменено 89 / 94,
  перестановка секций 92 / 71; худший случай на пределе работы — 129–150 мс медиана, 238 мс p95.
- **Библиотека**: свой Myers в `shared`; jsdiff 8.0.4 отвергнут (до 50 раз медленнее на частых
  правках: «почти всё» 4,7 с против 89 мс; абзац 20 KB — 1,4 с против 50 мс; нет общего бюджета и
  ограничения памяти); `prosemirror-changeset` — нужны шаги. Размер бандла не аргумент (единицы КБ gzip).
- **Предел работы**: не произведение длин, а редакционное расстояние и общий бюджет (`BLOCK_MAX_D` 5000,
  `WORD_MAX_D` 3000, `WORD_BUDGET` 20 млн суммы `D²`, нижняя оценка по мультимножеству); сверх него —
  блок «удалён и вставлен» и «Too many changes to show word by word».
- **Главный поток, не Worker**: бюджет ≤ 50 мс медиана для обычных правок, ≤ 200 мс на пределе. Проверено
  по просьбе критика: production-сборка Next 16.2.9 (Turbopack) собирает Worker, который импортирует
  `shared` через `@shared/*`, и он работает в Chromium под `next start`; запасной путь для тикета 05.
- **Модель результата** для всех 20 типов узлов, вид («+» / «−» через `content` с альтернативным
  текстом, двойные линии, обязательная рамка в forced colours, токены с контрастом), направление и три
  входа (`before=`), уточнение решения 7 ADR-0017 — в ADR.
- Не измерено и передано тикетам 02, 03 и 05: полная реализация на 20 узлах, отрисовка 955 KB результата,
  слабые устройства и другие браузеры, диктор для `content: … / "Inserted: "`.
