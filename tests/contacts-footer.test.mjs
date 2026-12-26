import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const load = async path => readFile(new URL('../' + path, import.meta.url), 'utf8');

for (const [locale, file] of [['ru','public/index.html'], ['en','public/en/index.html']]) {
  test(file + ': contacts follow booking, use actual map and real contact links', async () => {
    const html = await load(file);
    assert.ok(html.indexOf('id="contacts"') > html.indexOf('id="booking"'));
    const contacts = html.match(/<section class="contacts"[^>]*>[\s\S]*?<\/section>/)?.[0];
    assert.ok(contacts);
    assert.match(contacts, /oid=4995345436/);
    assert.match(contacts, /<iframe[^>]+title="[^"]+"[^>]+loading="lazy"/);
    assert.match(contacts, /href="tel:\+73902222555"/);
    assert.match(contacts, /href="tel:\+73902288000"/);
    assert.match(contacts, /rtext=~/);
    assert.match(contacts, /id="contacts-title"/);
    const footer = html.match(/<footer class="site-footer"[^>]*>[\s\S]*?<\/footer>/)?.[0];
    assert.ok(footer);
    assert.match(footer, /baran_i_biser_logo\.svg/);
    for(const id of ['about','menu','events','booking','contacts']) assert.ok(footer.includes('href="#'+id+'"'));
    assert.match(footer, /https:\/\/vk\.com\/baran_abakan/);
    assert.match(footer, /https:\/\/t\.me\/limerickgroup/);
    assert.ok(footer.includes('href="'+(locale==='en'?'/en/privacy':'/privacy')+'"'));
    assert.match(footer, /https:\/\/shumdev\.ru\//);
    assert.equal((html.match(/<!-- Футер -->/g)||[]).length,1);
    assert.equal((html.match(/<!-- Конец футера -->/g)||[]).length,1);
    assert.doesNotMatch(footer, /\{\{\w+\}\}/);
  });
}
