import {
  aggregateActivities,
  aggregatePethikada,
  aggregatePlan,
  aggregateUpcoming,
  buildAchievement,
  EntryRow,
} from './sda-report.aggregate';
import { SDA_PROGRAMMES } from './sda-programmes.data';

const entry = (over: Partial<EntryRow>): EntryRow => ({
  id: 'x',
  dsId: 'ds1',
  entryDate: '2026-03-10',
  entryTime: null,
  programmeCode: '1.1',
  beneficiariesCount: 10,
  gnName: null,
  gnNumber: null,
  schoolName: null,
  placeText: null,
  activityText: null,
  remarks: null,
  status: 'done',
  cancellationReason: null,
  ...over,
});

describe('SDA report aggregation', () => {
  it('aggregates Sampath Pethikada counts', () => {
    const r = aggregatePethikada({
      dsIds: ['ds1', 'ds2'],
      gnDivisionsInSystem: 20,
      profiles: [
        {
          dsId: 'ds1', dataUpdatedOn: null, noVocationalInstitute: true,
          industriesLt50: 4, industries50100: 2, industries100500: 1, industriesGt500: 0,
          noIndustries: false, selfEmploymentOpportunities: ' tailoring ', totalPopulation: 1000, gnDivisionCount: 10,
        },
        {
          dsId: 'ds2', dataUpdatedOn: null, noVocationalInstitute: false,
          industriesLt50: null, industries50100: null, industries100500: null, industriesGt500: null,
          noIndustries: true, selfEmploymentOpportunities: null, totalPopulation: 500, gnDivisionCount: 5,
        },
      ],
      schools: [
        {
          id: 's1', dsId: 'ds1', schoolType: 'government', name: 'A', medium: 'sinhala', upToOl: true, upToAl: true,
          alStreams: ['art', 'commerce'], alArtSubjects: null, alVocationalSubjects: null,
          studentsGrade9: 10, studentsGrade10: 20, studentsGrade11: 30, studentsGrade12: 5, studentsGrade13: 5,
        },
        {
          id: 's2', dsId: 'ds2', schoolType: 'private', name: 'B', medium: 'tamil', upToOl: true, upToAl: false,
          alStreams: [], alArtSubjects: null, alVocationalSubjects: null,
          studentsGrade9: 1, studentsGrade10: null, studentsGrade11: null, studentsGrade12: null, studentsGrade13: null,
        },
      ],
      institutes: [
        {
          id: 'i1', dsId: 'ds2', instituteType: 'ngo', name: 'I', tvecRegNo: null, medium: 'english', dropoutsLastYear: 7,
          courses: [
            { name: 'c1', qualification: 'nvq', language: 'english', duration: null, startDate: null, endDate: null },
            { name: 'c2', qualification: 'non_nvq', language: 'tamil', duration: null, startDate: null, endDate: null },
          ],
        },
      ],
    });
    expect(r.schools.total).toBe(2);
    expect(r.schools.byType).toMatchObject({ government: 1, private: 1, semi_government: 0 });
    expect(r.schools.alStreams).toMatchObject({ art: 1, commerce: 1, bst: 0 });
    expect(r.schools.studentsByGrade).toEqual({ '9': 11, '10': 20, '11': 30, '12': 5, '13': 5 });
    expect(r.schools.totalStudents).toBe(71);
    expect(r.institutes.dropoutsTotal).toBe(7);
    expect(r.institutes.courses).toMatchObject({ total: 2, nvq: 1, nonNvq: 1 });
    expect(r.industries).toMatchObject({ lt50: 4, total: 7, divisionsWithNoIndustries: 1 });
    expect(r.coverage).toMatchObject({ dsTotal: 2, withProfile: 2, noVocationalInstitute: 1 });
    expect(r.population.total).toBe(1500);
    expect(r.gnDivisions).toEqual({ declared: 15, inSystem: 20 });
    expect(r.selfEmployment).toEqual([{ dsId: 'ds1', text: 'tailoring' }]);
  });

  it('aggregates the plan and compares it with activities', () => {
    const plan = aggregatePlan(
      [
        { month: 3, programmeCode: '1.1', programmesCount: 2, beneficiaries: 50 },
        { month: 3, programmeCode: '6', programmesCount: 1, beneficiaries: null },
      ],
      SDA_PROGRAMMES,
    );
    expect(plan.byProgramme['1.1']).toEqual({ programmes: 2, beneficiaries: 50 });
    expect(plan.byMonth[2]).toEqual({ month: 3, programmes: 3, beneficiaries: 50 });
    expect(plan.totals).toEqual({ programmes: 3, beneficiaries: 50 });

    const ach = buildAchievement(
      plan,
      [entry({ beneficiariesCount: 20 }), entry({ programmeCode: '7' })], // 7 is not a plan programme
      SDA_PROGRAMMES,
    );
    expect(ach[2]).toEqual({
      month: 3, plannedProgrammes: 3, actualProgrammes: 1, plannedBeneficiaries: 50, actualBeneficiaries: 20,
    });
  });

  it('aggregates activities including leave days', () => {
    const a = aggregateActivities(
      [
        entry({}),
        entry({ programmeCode: '11', beneficiariesCount: null }),
        entry({ programmeCode: '12', entryDate: '2026-04-04', beneficiariesCount: null }),
      ],
      SDA_PROGRAMMES,
    );
    expect(a.total).toBe(3);
    expect(a.beneficiaries).toBe(10);
    expect(a.leaveDays).toMatchObject({ '11': 1, '12': 1, '13': 0 });
    expect(a.byMonth[2].count).toBe(2);
    expect(a.byMonth[3].count).toBe(1);
  });

  it('aggregates upcoming programmes and cancellation rate', () => {
    const u = aggregateUpcoming(
      [
        entry({ status: 'planned' }),
        entry({ status: 'cancelled', cancellationReason: 'rain' }),
        entry({ status: 'planned', entryDate: '2026-05-01' }),
        entry({ status: 'planned', entryDate: '2026-05-02' }),
      ],
      SDA_PROGRAMMES,
    );
    expect(u).toMatchObject({ total: 4, planned: 3, cancelled: 1, cancellationRate: 25 });
    expect(u.cancellations[0].cancellationReason).toBe('rain');
    expect(u.byMonth[2]).toMatchObject({ planned: 1, cancelled: 1 });
    expect(u.byProgramme['1.1']).toEqual({ planned: 3, cancelled: 1 });
  });
});
