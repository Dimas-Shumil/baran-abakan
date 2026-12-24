import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const template = await readFile(new URL('components/header.html', root), 'utf8');
const locales = JSON.parse(await readFile(new URL('components/header.locales.json', root), 'utf8'));
const escape = text => String(text).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const start = '<!-- Хедер -->';
const end = '<!-- Конец хедера -->';

for (const [language, filename] of [['ru','public/index.html'],['en','public/en/index.html']]) {
  const values = locales[language];
  const component = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (key === 'ruCurrent' || key === 'enCurrent') return key.startsWith(language) ? ' aria-current="page"' : '';
    if (!Object.hasOwn(values, key)) throw new Error('Нет перевода: ' + key);
    return escape(values[key]);
  }).trim();
  const url = new URL(filename, root);
  const html = await readFile(url, 'utf8');
  const first = html.indexOf(start), last = html.indexOf(end);
  if (first < 0 || last < first || html.indexOf(start, first + start.length) !== -1 || html.indexOf(end, last + end.length) !== -1) {
    throw new Error('Не найдена единственная область хедера: ' + filename);
  }
  const next = html.slice(0, first) + start + '\n' + component.split('\n').map(line => '  ' + line).join('\n') + '\n  ' + end + html.slice(last + end.length);
  if (next !== html) await writeFile(url, next);
  console.log('Хедер собран: ' + filename);
}
