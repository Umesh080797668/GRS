import { ExportJobService } from './export-job.service';

describe('duplicate report score bands', () => {
  const where = (classification: 'probable' | 'possible') =>
    (ExportJobService.prototype as any).buildDuplicateWhere({ classification });

  it('matches the bands used to classify duplicates', () => {
    expect(where('probable').score).toEqual({ gte: 70 });
    expect(where('possible').score).toEqual({ gte: 45, lt: 70 });
  });
});
