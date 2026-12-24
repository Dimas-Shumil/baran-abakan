import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const load = (path) => readFile(new URL('../' + path, import.meta.url));
for (const file of ['public/index.html', 'public/en/index.html']) {
  test(
    file +
      ': photographs incorporated in About, no separate Atmosphere section or link',
    async () => {
      const html = (await load(file)).toString();
      assert.match(
        html,
        /<div\s+class="events__grid swipe-track"\s+data-events-grid/,
      );
      const about = html.match(
        /<section\s+class="about"\s+id="about"[\s\S]*?<\/section>/,
      )?.[0];
      assert.ok(about);
      assert.match(about, /class="about__mosaic" data-photo-mosaic/);
      assert.equal((about.match(/data-photo-track/g) || []).length, 2);
      assert.match(about, /about__row--top/);
      assert.match(about, /about__row--bottom/);
      assert.match(about, /data-photo-pause[^>]+hidden/);
      assert.doesNotMatch(html, /id="gallery"|href="#gallery"/);
      const pictures = [
        ...about.matchAll(/src="(\/site\/img\/restaurant-[a-z-]+\.webp)"/g),
      ].map((m) => m[1]);
      assert.equal(pictures.length, 5);
      assert.equal(new Set(pictures).size, 5);
      for (const src of pictures) {
        const bytes = await load(src.slice(1));
        assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
        assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
      }
      assert.ok(
        about.indexOf('data-about-details') < about.indexOf('about__mosaic'),
      );
    },
  );
}
test('event archive retains its grid and does not have swipe track', async () => {
  for (const file of ['public/events.html', 'public/en/events.html']) {
    assert.doesNotMatch((await load(file)).toString(), /swipe-track/);
  }
});
test('local pinned Lenis and license are present', async () => {
  const source = (
    await load('site/scripts/modules/smooth-scroll.js')
  ).toString();
  assert.match(source, /pointer: fine/);
  assert.match(source, /prefers-reduced-motion: no-preference/);
  assert.match(source, /syncTouch: false/);
  assert.match(source, /lenis-1\.3\.32\.js/);
  assert.match(
    (await load('site/scripts/vendor/lenis-1.3.32.js')).toString(),
    /Lenis 1\.3\.32/,
  );
  assert.match(
    (await load('site/scripts/vendor/lenis-LICENSE.txt')).toString(),
    /MIT License/,
  );
});
