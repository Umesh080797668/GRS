import { cleanAnswers, comparabilityError, questionError, type Question } from './form-rules';

const q: Question = {
  key: 'transport', type: 'single', label: { en: 'Transport' },
  options: [{ code: 'bus', label: { en: 'Bus' } }, { code: 'bike', label: { en: 'Bike' } }],
};

describe('form rules', () => {
  it('validates questions', () => {
    expect(questionError([q])).toBeNull();
    expect(questionError([q, q])).toMatch(/repeated/);
    expect(questionError([{ ...q, options: [] }])).toMatch(/2 options/);
  });
  it('blocks redefining a published key', () => {
    expect(comparabilityError([{ ...q, label: { en: 'Reworded' } }], [[q]])).toBeNull();
    expect(comparabilityError([{ ...q, type: 'multi' }], [[q]])).toMatch(/new key/);
  });
  it('drops unknown or mistyped answers', () => {
    expect(cleanAnswers([q], { transport: 'bus', extra: 1 })).toEqual({ transport: 'bus' });
    expect(cleanAnswers([q], { transport: 'car' })).toEqual({});
  });
});
