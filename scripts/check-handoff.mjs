#!/usr/bin/env node
/**
 * HANDOFF.md — снимок состояния, а не журнал (ADR-0002).
 *
 * За месяц без правила удаления файл дорос до 4674 строк: каждая сессия
 * дописывала свой рассказ снизу, решённые вопросы помечались «(Закрыто)», но
 * оставались, и новая сессия, которой велено начинать с HANDOFF, прочитать его
 * целиком уже не могла. Уговор «переписывать, а не дописывать» держится только
 * до первой спешки, поэтому форма проверяется здесь:
 *
 *   · не больше MAX_LINES строк;
 *   · один заголовок первого уровня с датой снимка;
 *   · разделы второго уровня — ровно SECTIONS, в этом порядке;
 *   · в разделе не больше пунктов (строк `- `), чем разрешено;
 *   · заголовков третьего уровня нет — под ними и рос журнал по тикетам;
 *   · пометок «Закрыто» нет — решённое удаляется, ответ живёт в ADR или тикете.
 *
 * Куда уходит то, что не проходит: урок — `docs/lessons/<тема>.md`, рассказ о
 * сделанном — описание PR и тикет, история — `git log -p HANDOFF.md`.
 *
 * Использование:
 *   node scripts/check-handoff.mjs [файл]
 * По умолчанию файл — `HANDOFF.md`.
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'HANDOFF.md';

const MAX_LINES = 200;
const SECTIONS = [
  ['Сейчас в работе', 10],
  ['Production', 5],
  ['Ждёт владельца', 15],
  ['Риски и долги', 10],
  ['Дальше', 5],
  ['Где остальное', 10],
];

let text;
try {
  text = readFileSync(file, 'utf8');
} catch {
  // Пропавший файл — не «нечего проверять», а потерянное состояние.
  console.error(`${file} не читается.`);
  process.exit(1);
}

const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
const problems = [];

// Строки внутри ``` — пример, а не структура файла: заголовок в блоке кода
// не раздел и не пункт.
const fenced = [];
let inFence = false;
for (const line of lines) {
  const fence = /^\s*```/.test(line);
  fenced.push(inFence || fence);
  if (fence) inFence = !inFence;
}

if (lines.length > MAX_LINES) {
  problems.push(
    `${lines.length} строк при пределе ${MAX_LINES} — файл снова копит историю`,
  );
}

const titles = lines.filter((l, i) => !fenced[i] && /^# /.test(l));
if (
  titles.length !== 1 ||
  !/\d{4}-\d{2}-\d{2}/.test(titles[0]) ||
  !/(^|[^0-9a-f])[0-9a-f]{7,40}([^0-9a-f]|$)/.test(titles[0])
) {
  problems.push('нужен ровно один заголовок `# …` с датой снимка YYYY-MM-DD и SHA `main`');
}

// Пункт — строка любого списка любой вложенности: `- `, `* `, `+ `, `1. `.
// Считать только `- ` значило бы обходить предел сменой маркера.
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;

const found = [];
let current = null;
lines.forEach((line, i) => {
  const at = `строка ${i + 1}`;
  if (fenced[i]) return;
  if (/^#{3,} /.test(line)) {
    problems.push(`${at}: заголовок третьего уровня «${line}» — это журнал, а не снимок`);
  }
  // `\b` в JS не видит кириллицу, границы слова заданы руками: иначе
  // «закрытого эпика» или «незакрыто» сошли бы за пометку.
  if (/(^|[^а-яё])закрыт[аоы]?([^а-яё]|$)/i.test(line)) {
    problems.push(`${at}: пометка «закрыто» — решённое удаляется, ответ живёт в ADR или тикете`);
  }
  const section = /^## (.+)$/.exec(line);
  if (section) {
    current = { name: section[1].trim(), items: 0 };
    found.push(current);
  } else if (current && LIST_ITEM.test(line)) {
    current.items += 1;
  }
});

const names = found.map((s) => s.name);
const expected = SECTIONS.map(([name]) => name);
if (names.join('\n') !== expected.join('\n')) {
  problems.push(
    `разделы: «${names.join('», «')}»; ожидаются ровно «${expected.join('», «')}» в этом порядке`,
  );
}

for (const section of found) {
  const limit = SECTIONS.find(([name]) => name === section.name)?.[1];
  if (limit !== undefined && section.items > limit) {
    problems.push(`«${section.name}»: ${section.items} пунктов при пределе ${limit}`);
  }
}

if (problems.length > 0) {
  console.error(`${file} не по форме снимка (ADR-0002):\n`);
  for (const p of problems) console.error(`  · ${p}`);
  console.error(
    `\nФайл переписывается, а не дописывается: каждый пункт либо ещё верен,\n` +
      `либо переезжает на своё место (урок — docs/lessons, рассказ — PR и тикет),\n` +
      `либо удаляется. История остаётся в git log -p ${file}.\n`,
  );
  process.exit(1);
}

console.log(`${file}: ${lines.length} строк, ${found.length} разделов — по форме снимка.`);
