import { summariseSkills } from './skills-demand';

const g = (code: string, qualification: string | null, count: number) => ({ areaId: 'a', code, qualification, count });

describe('summariseSkills', () => {
  it('drops small groups and rounds the rest', () => {
    const rows = summariseSkills([g('X', null, 9), g('Y', 'VOC_NONE', 23)], new Map());
    expect(rows).toEqual([{ areaId: 'a', code: 'Y', interested: 20, untrained: 20, courses: 0, action: 'open' }]);
  });

  it('does not suggest opening a course while courses are unclassified', () => {
    const [row] = summariseSkills([g('X', null, 20)], new Map([['a|Y', 1]]), new Set(['a']));
    expect(row).toMatchObject({ courses: 0, action: 'check' });
  });

  it('withholds the gap when the remainder is small', () => {
    const [row] = summariseSkills([g('X', null, 30), g('X', 'NVQ', 3)], new Map([['a|X', 2]]));
    expect(row).toMatchObject({ interested: 30, untrained: null, action: 'expand' });
  });
});
