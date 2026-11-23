#!/usr/bin/env node
/**
 * Корневой CLAUDE.md — правила и оглавление, а не описания возможностей.
 *
 * Он дорос до 5746 строк, и агент читал его целиком в каждой сессии. Описания
 * возможностей лежат в `docs/features/<область>.md`; корень держит стек,
 * команды, договорённости и оглавление. Проверка:
 *
 *   · корень не больше MAX_LINES строк;
 *   · каждый `docs/features/*.md` назван в оглавлении корня;
 *   · каждая ссылка оглавления на `docs/features/…` указывает на существующий файл.
 *
 * Куда переносить текст, не прошедший проверку: описание возможности — в
 * `docs/features/<область>.md` того же PR; новая область — новый файл и одна
 * строка оглавления в корне.
 *
 * Использование:
 *   node scripts/check-claude-md.mjs [корень репозитория]
 * По умолчанию — текущий каталог.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? '.';
const MAX_LINES = 400;
const FEATURES = 'docs/features';

const problems = [];
let text = '';
try {
  text = readFileSync(join(root, 'CLAUDE.md'), 'utf8');
} catch {
  console.error('CLAUDE.md не читается.');
  process.exit(1);
}

const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
if (lines.length > MAX_LINES) {
  problems.push(
    `CLAUDE.md: ${lines.length} строк при пределе ${MAX_LINES}. Описание возможности пишется в ${FEATURES}/<область>.md, в корень идут только стек, команды и договорённости`,
  );
}

const dir = join(root, FEATURES);
const files = existsSync(dir)
  ? readdirSync(dir).filter((name) => name.endsWith('.md'))
  : [];
const linked = new Set(
  [...text.matchAll(/docs\/features\/([A-Za-z0-9._-]+\.md)/g)].map((m) => m[1]),
);

for (const name of files) {
  if (!linked.has(name)) {
    problems.push(
      `${FEATURES}/${name} не назван в оглавлении CLAUDE.md: добавьте строку таблицы «область → файл»`,
    );
  }
}
for (const name of linked) {
  if (!files.includes(name)) {
    problems.push(
      `оглавление CLAUDE.md указывает на ${FEATURES}/${name}, а файла нет: создайте его или уберите строку`,
    );
  }
}

if (problems.length > 0) {
  console.error(`CLAUDE.md — не по форме:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(
  `CLAUDE.md: ${lines.length} строк, ${files.length} файлов в ${FEATURES} — по форме.`,
);
