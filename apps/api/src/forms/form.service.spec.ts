import { FormService } from './form.service';

jest.mock('./form-answers', () => ({
  sealAnswers: (a: object) => `sealed:${JSON.stringify(a)}`,
  openAnswers: (s: string) => JSON.parse(s.slice(7)),
  readable: () => [],
}));

const form = {
  id: 'f1', version: 2, target: 'client',
  questions: [{ key: 'note', type: 'text', label: { en: 'Note' } }],
};

function setup(saved: string | null, role?: string) {
  const tx = {
    formAnswer: { findUnique: jest.fn().mockResolvedValue(saved ? { answers: saved } : null), upsert: jest.fn() },
    clientAudit: { create: jest.fn() },
  };
  const prisma = {
    client: { findMany: jest.fn().mockResolvedValue([{ id: 'c1' }]) },
    household: { findMany: jest.fn().mockResolvedValue([]) },
    formVersion: { findMany: jest.fn().mockResolvedValue([form]) },
    $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  const service = new FormService(prisma as never, { getClientScopeFilter: () => ({}), getHouseholdScopeFilter: () => ({}) } as never);
  const save = (note: string, more: object = {}) => service.saveAnswers({ userId: 'u1', role } as never, {
    items: [{ target: 'client', subjectId: 'c1', formVersionId: 'f1', answers: { note }, ...more }],
  });
  return { tx, save };
}

describe('extra answer audit', () => {
  it('does not audit the first upload or an unchanged resend', async () => {
    for (const saved of [null, 'sealed:{"note":"a"}']) {
      const { tx, save } = setup(saved);
      await save('a');
      expect(tx.clientAudit.create).not.toHaveBeenCalled();
    }
  });
  it('audits a change with the values encrypted', async () => {
    const { tx, save } = setup('sealed:{"note":"a"}');
    await save('b', { reason: 'Wrong entry' });
    expect(tx.clientAudit.create.mock.calls[0][0].data).toMatchObject({
      clientId: 'c1', changedBy: 'u1', reason: 'Wrong entry',
      before: { 'extra.v2.note': 'sealed:{"v":"a"}' }, after: { 'extra.v2.note': 'sealed:{"v":"b"}' },
    });
  });
  it('returns a conflict when the saved value moved on', async () => {
    const { tx, save } = setup('sealed:{"note":"c"}');
    const res = await save('b', { base: { note: 'a' } });
    expect(res.results[0].status).toBe('conflict');
    expect(tx.formAnswer.upsert).not.toHaveBeenCalled();
  });
  it('stops a field agent changing saved answers but accepts a resend', async () => {
    const { tx, save } = setup('sealed:{"note":"a"}', 'team_member');
    expect((await save('b')).results[0].status).toBe('rejected');
    expect(tx.formAnswer.upsert).not.toHaveBeenCalled();
    expect((await save('a')).results[0].status).toBe('ok');
  });
});
