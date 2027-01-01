import {
  announceAfterCommit,
  emitDataWrite,
  onDataWrite,
} from './cache-invalidation';

const write = { model: 'District', operation: 'create', args: {}, result: {} };

describe('announceAfterCommit', () => {
  let seen = 0;
  let off: () => void;
  beforeEach(() => {
    seen = 0;
    off = onDataWrite(() => void seen++);
  });
  afterEach(() => off());

  it('repeats a write once the transaction has ended', async () => {
    await announceAfterCommit(async () => {
      await emitDataWrite(write);
      expect(seen).toBe(1);
    });
    expect(seen).toBe(2);
  });

  it('repeats it once when transactions are nested, and after a failure', async () => {
    await expect(
      announceAfterCommit(() =>
        announceAfterCommit(async () => {
          await emitDataWrite(write);
          throw new Error('rolled back');
        }),
      ),
    ).rejects.toThrow('rolled back');
    expect(seen).toBe(2);
  });
});
