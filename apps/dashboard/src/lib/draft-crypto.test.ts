import test from 'node:test';
import assert from 'node:assert/strict';
import { importDraftKey, openDrafts, sealDrafts } from './draft-crypto.ts';

const keyOf = (fill: number) => importDraftKey(Buffer.alloc(32, fill).toString('base64'));

test('sealed drafts hide their content and open only with the same key', async () => {
  const sealed = await sealDrafts(await keyOf(1), [{ clientName: 'Kamal' }]);
  assert.ok(!sealed.includes('Kamal'));
  assert.deepEqual(await openDrafts(await keyOf(1), sealed), [{ clientName: 'Kamal' }]);
  await assert.rejects(openDrafts(await keyOf(2), sealed));
});

test('older plain drafts are still read', async () => {
  assert.deepEqual(await openDrafts(await keyOf(1), '[{"id":"a"}]'), [{ id: 'a' }]);
});
