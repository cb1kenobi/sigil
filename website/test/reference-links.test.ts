import { referenceDoc, referenceLink } from '../src/lib/reference.ts';
import { REPO_URL } from '../src/lib/site.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/**
 * Where a link in a generated command reference page goes.
 *
 * The pages are written by `sigil reference` from the commands' own declarations, so a pointer
 * to a guide is an address in the repository (SIG-1264): the same text is the `--help` screen,
 * where only a full address is a link. The site sends it to the guide's page.
 */

describe('a link in the command reference', () => {
  it('should send a page of the reference to its route, as it always has', () => {
    assert.equal(referenceLink('add.md'), '/reference/add');
    assert.equal(referenceLink('index.md'), '/reference');
  });

  it('should send a guide in the repository to its page on this site', () => {
    assert.equal(
      referenceLink(`${REPO_URL}/blob/main/packages/sigil/docs/native-addons.md`),
      '/docs/native-addons'
    );
    assert.equal(
      referenceLink(
        `${REPO_URL}/blob/main/packages/sigil/docs/native-addons.md#package-for-another-target`
      ),
      '/docs/native-addons#package-for-another-target'
    );
  });

  it('should leave any other address alone, or send it to the file on GitHub', () => {
    assert.equal(referenceLink('https://example.com/a.md'), 'https://example.com/a.md');
    assert.equal(referenceLink(undefined), undefined);
    assert.equal(
      referenceLink(`${REPO_URL}/blob/main/packages/cli/README.md#packaging-a-binary`),
      `${REPO_URL}/blob/main/packages/cli/README.md#packaging-a-binary`
    );
  });

  it('should have the build and package pages point at the native addons guide', () => {
    for (const slug of ['build', 'package']) {
      const body = referenceDoc(slug)?.body ?? '';
      const links = [...body.matchAll(/https:\/\/\S+native-addons\.md/g)].map((m) => m[0]);

      assert.ok(links.length > 0, slug);
      for (const link of links) {
        assert.equal(referenceLink(link), '/docs/native-addons', slug);
      }
    }
  });
});
