import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSdaSheets, safeCell } from './sda-report-export.ts';
import type { SdaReport } from './sda.ts';
import { TRANSLATIONS } from './translations.ts';

const t = (k: string) => TRANSLATIONS.en[k] ?? k;

const programmes = [
  { code: '1.1', group: 1, nameEn: 'Guidance', nameSi: 'x', placeType: 'gn', hasTarget: true, hasBeneficiaries: true, requiresText: false, inPlan: true },
  { code: '11', group: 11, nameEn: 'Personal leave', nameSi: 'y', placeType: 'none', hasTarget: false, hasBeneficiaries: false, requiresText: false, inPlan: false },
] as any;

const report = {
  generatedAt: '2026-12-08T00:00:00Z',
  period: { year: 2026, month: null },
  scope: { level: 'ds', districtName: null, dsDivisions: [{ id: 'd1', nameEn: 'Kandy DS', nameSi: 'k', nameTa: 'k', district: { nameEn: 'Kandy', nameSi: '', nameTa: '' } }] },
  programmes: { groups: [], items: programmes },
  pethikada: {
    coverage: { dsTotal: 1, withProfile: 1, noIndustries: 0, noVocationalInstitute: 0 },
    schools: { total: 1, byType: {}, byMedium: {}, upToOl: 1, upToAl: 0, alStreams: {}, studentsByGrade: {}, totalStudents: 10 },
    institutes: { total: 1, byType: {}, byMedium: {}, dropoutsTotal: 3, courses: { total: 1, nvq: 1, nonNvq: 0, byLanguage: {} } },
    industries: { lt50: 1, b50100: 2, b100500: 3, gt500: 4, total: 10, divisionsWithNoIndustries: 0 },
    population: { total: 999 },
    gnDivisions: { declared: 5, inSystem: 6 },
    selfEmployment: [{ dsId: 'd1', text: '=cmd()' }],
    profileRows: [{ dsId: 'd1', dataUpdatedOn: '2026-12-01', noVocationalInstitute: false, industriesLt50: 1, industries50100: 2, industries100500: 3, industriesGt500: 4, noIndustries: false, totalPopulation: 999, gnDivisionCount: 5 }],
    schoolRows: [{ dsId: 'd1', name: 'School A', schoolType: 'government', medium: 'sinhala', upToOl: true, upToAl: false, alStreams: [], studentsGrade9: 10 }],
    instituteRows: [{ dsId: 'd1', name: 'Inst', instituteType: 'ngo', tvecRegNo: 'T1', medium: 'english', dropoutsLastYear: 3, courses: [{ name: 'C', qualification: 'nvq', language: 'english', duration: '6m', startDate: null, endDate: null }] }],
    truncated: false,
  },
  plan: { byProgramme: { '1.1': { programmes: 2, beneficiaries: 40 } }, byMonth: [], matrix: { '1.1': { 3: { programmes: 2, beneficiaries: 40 } } }, totals: { programmes: 2, beneficiaries: 40 } },
  activities: {
    total: 1, beneficiaries: 0, byProgramme: {}, byMonth: [], leaveDays: {}, truncated: false,
    rows: [{ id: 'a', dsId: 'd1', entryDate: '2026-03-02', entryTime: null, programmeCode: '11', beneficiariesCount: null, gnName: null, gnNumber: null, schoolName: null, placeText: null, activityText: null, remarks: null, status: 'done', cancellationReason: null }]
  },
  upcoming: { total: 0, planned: 0, cancelled: 0, cancellationRate: 0, byProgramme: {}, byMonth: [], cancellations: [], rows: [], truncated: false },
  achievement: [{ month: 3, plannedProgrammes: 2, actualProgrammes: 1, plannedBeneficiaries: 40, actualBeneficiaries: 5 }],
} as unknown as SdaReport;

test('safeCell neutralises spreadsheet formulas', () => {
  assert.equal(safeCell('=1+1'), "'=1+1");
  assert.equal(safeCell('@x'), "'@x");
  assert.equal(safeCell(5), 5);
  assert.equal(safeCell(null), '');
});

test('buildSdaSheets produces the eight sheets with real data', () => {
  const sheets = buildSdaSheets(report, t, 'en');
  assert.deepEqual(sheets.map((s) => s.name), [
    'Summary', 'DS information', 'Schools', 'Vocational institutes', 'Monthly plan', 'Activities', 'Upcoming programmes', 'Plan vs actual',
  ]);
  const byName = Object.fromEntries(sheets.map((s) => [s.name, s.rows]));
  assert.equal(byName['Schools'][1][1], 'School A');
  assert.equal(byName['Vocational institutes'][1][6], 'C'); // course row
  assert.equal(byName['DS information'][1][10], "'=cmd()"); // injection guard applied
  // plan matrix: programme 1.1, March = columns 1 + (3-1)*2 + 1
  assert.equal(byName['Monthly plan'][1][1 + 2 * 2], 2);
  assert.equal(byName['Monthly plan'][1][2 + 2 * 2], 40);
  // leave day has no place and no beneficiaries
  assert.equal(byName['Activities'][1][3], '11. Personal leave');
  assert.equal(byName['Activities'][1][5], '');
  assert.equal(byName['Plan vs actual'][1][2], 1);
});
