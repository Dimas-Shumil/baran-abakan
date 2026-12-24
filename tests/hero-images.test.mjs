import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const variants = ['mobile', 'tablet', '1420', '1920', '1920-wide', '2440', '3480'];
for (const page of ['public/index.html', 'public/en/index.html']) {
  test(`${page}: uses all seven responsive photographic compositions`, async () => {
    const html = await readFile(new URL(page, root), 'utf8');
    const picture = html.match(/<picture class="hero__visual"[^>]*>([\s\S]*?)<\/picture>/)?.[1];
    assert.ok(picture, 'Expected responsive picture');
    const images = picture.match(/<img\b/g) ?? [];
    assert.equal(images.length, 1, 'Only one photograph element, not duplicated');
    for (const variant of variants) {
      const file = `site/img/hero-${variant}.webp`;
      assert.ok(picture.includes('/' + file), `Missing ${variant} candidate`);
      assert.ok((await stat(new URL(file, root))).size > 0);
    }
    assert.ok(!html.includes('hero__fill'));
  });
}
test('hero photograph covers its area without edge fading', async () => {
  const scss = await readFile(new URL('site/styles/main.scss', root), 'utf8');
  assert.match(scss, /object-fit:\s*cover/);
  assert.doesNotMatch(scss, /mask-image|hero__fill|(?:^|\n)\s*filter:\s*blur/);
});
