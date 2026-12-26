import assert from 'node:assert/strict';
import { test } from 'node:test';
import { districtFile, matchAreas } from './gn-map.ts';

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
