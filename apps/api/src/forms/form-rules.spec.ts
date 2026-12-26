import { changedKeys, cleanAnswers, comparabilityError, questionError, type Question } from './form-rules';

const q: Question = {
  key: 'transport', type: 'single', label: { en: 'Transport', si: 'ප්‍රවාහනය', ta: 'போக்குவரத்து' },
  options: [{ code: 'bus', label: { en: 'Bus', si: 'බස්', ta: 'பேருந்து' } }, { code: 'bike', label: { en: 'Bike', si: 'බයිසිකල්', ta: 'சைக்கிள்' } }],
};

describe('form rules', () => {
  it('validates questions', () => {
    expect(questionError([q])).toBeNull();
    expect(questionError([q, q])).toMatch(/repeated/);
    expect(questionError([{ ...q, options: [] }])).toMatch(/2 options/);
    expect(questionError([{ ...q, label: { en: 'Transport' } }])).toMatch(/Sinhala and Tamil/);
  });
  it('blocks redefining a published key', () => {
    expect(comparabilityError([{ ...q, label: { en: 'Reworded', si: 'අ', ta: 'அ' } }], [[q]])).toBeNull();
    expect(comparabilityError([{ ...q, type: 'multi' }], [[q]])).toMatch(/new key/);
  });
  it('drops unknown or mistyped answers', () => {
    expect(cleanAnswers([q], { transport: 'bus', extra: 1 })).toEqual({ transport: 'bus' });
    expect(cleanAnswers([q], { transport: 'car' })).toEqual({});
  });
  it('finds changed answers, ignoring the order of choices', () => {
    expect(changedKeys({ a: ['x', 'y'], b: 1 }, { a: ['y', 'x'], b: 2, c: true })).toEqual(['b', 'c']);
  });
});
