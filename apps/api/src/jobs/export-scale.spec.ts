import * as ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ExportJobService, HEARTBEAT_MS, XLSX_MAX_DATA_ROWS } from './export-job.service';
import { STALE_RUNNING_MS } from './export-job.utils';

/** What only shows at national scale: the worksheet row limit and jobs that outlive the stale timeout. */
describe('ExportJobService at scale', () => {
  const candidate = (i: number) => ({
    id: `d${i}`,
    score: 0.9,
    status: 'pending',
    createdAt: new Date(),
    clientARecord: null,
    clientBRecord: null,
    reviewer: null,
  });

  const fakePrisma = (rows: () => Promise<unknown[]>) => ({
    profile: { findUnique: jest.fn().mockResolvedValue({ role: 'sda' }) },
    exportJob: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'job-12345678',
        kind: 'duplicates',
        requestedBy: 'u1',
        approverId: 'u2',
        status: 'running',
        filters: { lang: 'en', format: 'xlsx' },
      }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    duplicateCandidate: { findMany: jest.fn(rows) },
  });

  const run = async (prisma: any, rowsPerSheet?: number) => {
    const copy = path.join(os.tmpdir(), `grs-scale-${process.pid}-${Math.random()}.xlsx`);
    const storage: any = {
      isConfigured: () => true,
      uploadFromFile: async (objectPath: string, local: string) => {
        await fs.promises.copyFile(local, copy);
        return { path: objectPath };
      },
      createSignedUrl: async () => ({ signedUrl: 'x' }),
    };
    const service = new ExportJobService(prisma, storage);
    if (rowsPerSheet) (service as any).xlsxRowsPerSheet = rowsPerSheet;
    await service.processExport('job-12345678');
    return copy;
  };

  it('starts a new worksheet, with headers, when one is full', async () => {
    const file = await run(
      fakePrisma(async () => [0, 1, 2, 3, 4].map(candidate)),
      2,
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(file);
    await fs.promises.unlink(file);

    const sheets = book.worksheets.slice(1); // after the cover sheet
    expect(sheets).toHaveLength(3);
    expect(sheets.map((s) => s.rowCount)).toEqual([3, 3, 2]); // header + data
    const header = sheets[0].getRow(1).values;
    for (const sheet of sheets) expect(sheet.getRow(1).values).toEqual(header);
    expect(new Set(sheets.map((s) => s.name)).size).toBe(3);
  });

  it('leaves room for the header in Excel\'s row limit', () => {
    expect(XLSX_MAX_DATA_ROWS + 1).toBe(1_048_576);
  });

  it('renews the lock while a long job is still running', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      let release!: (rows: unknown[]) => void;
      const prisma = fakePrisma(
        () => new Promise((resolve) => (release = resolve)),
      );
      const done = run(prisma);
      await jest.advanceTimersByTimeAsync(STALE_RUNNING_MS * 2);
      expect(prisma.exportJob.updateMany.mock.calls.length).toBeGreaterThanOrEqual(
        (STALE_RUNNING_MS * 2) / HEARTBEAT_MS - 1,
      );
      release([]);
      await fs.promises.unlink(await done);
      const calls = prisma.exportJob.updateMany.mock.calls.length;
      await jest.advanceTimersByTimeAsync(HEARTBEAT_MS * 3);
      expect(prisma.exportJob.updateMany.mock.calls.length).toBe(calls); // stopped
    } finally {
      jest.useRealTimers();
    }
  });
});
