import assert from 'node:assert/strict';
import { test } from 'node:test';
import { districtFile, linkByName, matchAreas } from './gn-map.ts';

test('matches GN areas to boundaries by DS and name', () => {
  const boundary = (d: string, n: string) => ({ d, n, r: [] });
  const area = (name: string) => ({ gnId: name, dsName: 'Kotte', name });
  const { matched, unmatched } = matchAreas(
    [boundary('Kotte', 'Pita Kotte - East'), boundary('Kotte', 'Twin'), boundary('Kotte', 'Twin')],
    [area('pita kotte east'), area('Twin'), area('Missing')],
  );
  assert.equal(matched.get(0)?.gnId, 'pita kotte east');
  assert.deepEqual(unmatched.map((a) => a.gnId), ['Twin', 'Missing']);
  assert.equal(districtFile('Nuwara Eliya'), '/geo/nuwaraeliya.json');
});

test('links English and Sinhala forms of the same name', () => {
  const link = (outline: string, row: string) => linkByName([outline], [row], (r) => [r]).get(0);
  assert.equal(link('Suriyapathana Ihala', 'Suriyapathana Upper'), 'Suriyapathana Upper');
  assert.equal(link('Muruthawela Pahala', 'Lower Muruthawela'), 'Lower Muruthawela');
  assert.equal(link('Sooriyapaluwa North', 'Suriyapaluwa Uthura'), 'Suriyapaluwa Uthura');
  assert.equal(link('Matara Four Gravets', 'Matara 4 Gravets'), 'Matara 4 Gravets');
  assert.equal(link('Islands North (Kayts)', 'Kayts'), 'Kayts');
  assert.equal(link('Walasmulla Ihala', 'Walasmulla Pahala'), undefined);
});

test('an unclear name is not guessed', () => {
  assert.equal(linkByName(['Kotte Ihala', 'Kotte Uda'], ['Kotte Upper'], (r) => [r]).size, 0);
  assert.equal(linkByName(['Twin'], ['Twin', 'twin'], (r) => [r]).size, 0);
});
