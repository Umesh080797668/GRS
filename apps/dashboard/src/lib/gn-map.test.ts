import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverageBand, coveragePercent, districtFile, linkByName, linkOutlines, matchAreas, outlineKeys } from './gn-map.ts';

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

test('a saved code wins over the name, and repeated names get their own key', () => {
  const boundary = (n: string, c?: string) => ({ d: 'Kotte', n, r: [], c });
  const area = (gnId: string, name: string, gnCode: string | null) => ({ gnId, gnCode, dsName: 'Kotte', name });
  const boundaries = [boundary('Twin'), boundary('Twin'), boundary('Welikada')];
  assert.deepEqual(outlineKeys(boundaries, 'Colombo').slice(0, 2), ['Colombo/Kotte/Twin', 'Colombo/Kotte/Twin#2']);
  const { matched, unmatched } = linkOutlines(
    boundaries,
    [area('a', 'Twin', 'Colombo/Kotte/Twin#2'), area('b', 'Welikada', null), area('c', 'Missing', 'gone')],
    'Colombo',
  );
  assert.equal(matched.get(1)?.gnId, 'a');
  assert.equal(matched.get(2)?.gnId, 'b');
  assert.deepEqual(unmatched.map((a) => a.gnId), ['c']);
});

test('uses official codes, and still reads a key saved before the files had them', () => {
  const boundaries = [{ d: 'Kotte', n: 'One', r: [], c: 'LK1103005' }, { d: 'Kotte', n: 'Two', r: [], c: 'LK1103010' }];
  const area = (gnId: string, gnCode: string) => ({ gnId, gnCode, dsName: 'Kotte', name: gnId });
  const { matched } = linkOutlines(boundaries, [area('x', 'LK1103010'), area('y', 'Colombo/Kotte/One')], 'Colombo');
  assert.equal(matched.get(1)?.gnId, 'x');
  assert.equal(matched.get(0)?.gnId, 'y');
});

test('bands coverage without rounding up to finished', () => {
  assert.equal(coverageBand(0, 0), 'unsurveyed');
  assert.equal(coverageBand(10, 0), 'unsurveyed');
  assert.equal(coverageBand(10, 4), 'low');
  assert.equal(coverageBand(10, 5), 'mid');
  assert.equal(coverageBand(10, 9), 'high');
  assert.equal(coveragePercent(1000, 999), 99);
});
