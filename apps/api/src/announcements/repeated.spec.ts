import { repeatedMistakes } from './repeated';

describe('repeatedMistakes', () => {
  it('keeps only areas that reach the threshold', () => {
    const age = { gnId: 'a', reason: 'wrong_age' };
    expect(repeatedMistakes([age, age, age, { gnId: 'b', reason: 'wrong_age' }])).toEqual([{ ...age, count: 3 }]);
  });
});
