import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const escape = text => String(text).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const components = [];
for (const [name, title, start, end] of [
  ['header', 'Хедер', '<!-- Хедер -->', '<!-- Конец хедера -->'],
  ['footer', 'Футер', '<!-- Футер -->', '<!-- Конец футера -->']
]) {
  const template = await readFile(new URL('components/' + name + '.html', root), 'utf8');
  const locales = JSON.parse(await readFile(new URL('components/' + name + '.locales.json', root), 'utf8'));
  components.push({ name, title, start, end, template, locales });
}

for (const [language, filename] of [['ru','public/index.html'],['en','public/en/index.html']]) {
  const url = new URL(filename, root);
  const original = await readFile(url, 'utf8');
  const newline = original.includes('\r\n') ? '\r\n' : '\n';
  let html = original;
  for (const {title, start, end, template, locales} of components) {
    const values = locales[language];
    const component = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (key === 'ruCurrent' || key === 'enCurrent') return key.startsWith(language) ? ' aria-current="page"' : '';
      if (!Object.hasOwn(values, key)) throw new Error('Нет перевода: ' + key);
      return escape(values[key]);
    }).trim();
    const first = html.indexOf(start), last = html.indexOf(end);
    if (first < 0 || last < first || html.indexOf(start, first + start.length) !== -1 || html.indexOf(end, last + end.length) !== -1) {
      throw new Error('Не найдена единственная область компонента ' + title + ': ' + filename);
    }
    const indent = html.slice(html.lastIndexOf('\n', first) + 1, first).match(/^\s*$/)?.[0] || '';
    html = html.slice(0, first) + start + newline
      + component.split(/\r?\n/).map(line => indent + line).join(newline)
      + newline + indent + end + html.slice(last + end.length);
    console.log(title + ' собран: ' + filename);
  }
  if (html !== original) await writeFile(url, html);
}
