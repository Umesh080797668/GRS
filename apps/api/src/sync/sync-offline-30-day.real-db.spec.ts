import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { SyncService } from './sync.service';
import { FormService } from '../forms/form.service';
import { UserRole, ScopeContext } from '../common/scope/scope.types';
import type { SyncPushDto } from './dto/sync-push.dto';

/**
 * A phone that comes back after 30 days offline, against a real PostgreSQL database.
 * The merge rules these cases pin are written up in docs/SYNC_MERGE.md.
 */
describe('Real PostgreSQL: sync after 30 days offline', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const monthAgo = () => new Date(Date.now() - 30 * DAY).toISOString();

  let app: TestingModule;
  let prisma: PrismaService;
  let sync: SyncService;
  let leader: ScopeContext; // Level 4: may edit synced records
  let agent: ScopeContext; // Level 5
  let houseId: string;
  let teamId: string;
  let otherTeamId: string;

  const record = (id: string, name: string, baseVersion = 0) => ({
    id,
    base_version: baseVersion,
    client_updated_at: monthAgo(),
    data: {
      household_id: houseId,
      name,
      age: 30,
      gender: 'F',
      info_provided_by: 'self',
      consent_given: true,
      consent_at: monthAgo(),
      consent_version: 'consent.v1',
    },
  });

  const push = (who: ScopeContext, records: ReturnType<typeof record>[]) =>
    sync.pushRecords(who, {
      device_id: 'phone-offline',
      app_version: '2.0.0',
      schema_version: 2,
      records,
    } as unknown as SyncPushDto);

  /** What a supervisor's correction does to the row (see ClientService). */
  const correct = (id: string, name: string) =>
    prisma.client.update({
      where: { id },
      data: {
        name,
        nameNorm: name.toLowerCase(),
        contentHash: `corrected-${randomUUID()}`,
        serverVersion: { increment: 1 },
      },
    });

  const stored = (id: string) => prisma.client.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    prisma = app.get(PrismaService);
    sync = app.get(SyncService);

    const district = await prisma.district.create({
      data: { nameSi: 'කොළඹ', nameTa: 'கொழும்பு', nameEn: `Offline ${randomUUID()}` },
    });
    const ds = await prisma.divisionalSecretariat.create({
      data: { districtId: district.id, nameSi: 'ක', nameTa: 'க', nameEn: `DS ${randomUUID()}` },
    });
    const gn = await prisma.gnDivision.create({
      data: { dsId: ds.id, gnNumber: `OFF-${randomUUID().slice(0, 8)}`, gnName: 'Offline GN' },
    });
    const team = await prisma.team.create({ data: { gnId: gn.id, teamNo: 1, maxMembers: 10 } });
    const other = await prisma.team.create({ data: { gnId: gn.id, teamNo: 2, maxMembers: 10 } });
    teamId = team.id;
    otherTeamId = other.id;

    const profile = () =>
      prisma.profile.create({
        data: {
          userCode: `GRS${String(Math.floor(Math.random() * 9e9) + 1e9)}`,
          passwordHash: 'not-for-login',
          role: UserRole.admin,
          fullName: 'Offline Test',
        },
      });
    const base = { teamId, gnId: gn.id, dsId: ds.id, districtId: district.id };
    leader = { ...base, userId: (await profile()).id, role: UserRole.cdc_secretary };
    agent = { ...base, userId: (await profile()).id, role: UserRole.team_member };

    houseId = (
      await prisma.household.create({
        data: {
          districtId: district.id,
          dsId: ds.id,
          gnId: gn.id,
          teamId,
          serialNo: 1,
          houseNo: 'O-1',
          houseNoNorm: 'O-1',
          houseLeaderName: 'Leader',
          createdBy: leader.userId,
        },
      })
    ).id;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
  });

  it('accepts a month of new records once, however often they are resent', async () => {
    const batch = Array.from({ length: 50 }, (_, i) => record(randomUUID(), `Person ${i}`));
    const first = await push(agent, batch);
    const again = await push(agent, batch);

    for (const r of [...first.results, ...again.results]) {
      expect(r).toMatchObject({ status: 'ok', server_version: 1 });
    }
    const row = await stored(batch[0].id);
    // Dated when the interview happened, not when it was uploaded.
    expect(Date.now() - row.collectedAt!.getTime()).toBeGreaterThan(29 * DAY);
  });

  it('keeps a correction when the phone never heard that its first upload arrived', async () => {
    const id = randomUUID();
    await push(leader, [record(id, 'Typed Wrnog')]); // response lost
    await correct(id, 'Typed Right');

    const retry = await push(leader, [record(id, 'Typed Wrnog', 0)]);

    expect(retry.results[0]).toMatchObject({ status: 'stale', code: 'STALE_VERSION', server_version: 2 });
    expect((await stored(id)).name).toBe('Typed Right');
  });

  it('still takes a later edit of an upload whose response was lost, if nobody else touched it', async () => {
    const id = randomUUID();
    await push(leader, [record(id, 'Before')]); // response lost
    const edit = await push(leader, [record(id, 'After', 0)]);

    expect(edit.results[0]).toMatchObject({ status: 'ok', server_version: 2 });
    expect((await stored(id)).name).toBe('After');
  });

  it('does not overwrite a correction that lands while the batch is being processed', async () => {
    const id = randomUUID();
    await push(leader, [record(id, 'Original')]);

    // Run the correction between the server's read of the row and its write.
    const delegate = prisma.client;
    const read = delegate.findMany.bind(delegate);
    const spy = jest.spyOn(delegate, 'findMany').mockImplementationOnce((async (args: any) => {
      const rows = await read(args);
      await correct(id, 'Corrected meanwhile');
      return rows;
    }) as any);

    const res = await push(leader, [record(id, 'Offline edit', 1)]);
    spy.mockRestore();

    expect(res.results[0]).toMatchObject({ status: 'stale', code: 'RACE_CONFLICT' });
    expect((await stored(id)).name).toBe('Corrected meanwhile');
  });

  it('keeps corrected extra answers when the first upload is sent again', async () => {
    const id = randomUUID();
    await push(leader, [record(id, 'Has extra answers')]);
    const form = await prisma.formVersion.create({
      data: {
        target: 'client',
        version: Math.floor(Math.random() * 1_000_000),
        title: 'Offline test form',
        createdBy: leader.userId,
        status: 'national',
        questions: [{ key: 'note', type: 'text', required: false, label: { en: 'Note' } }],
      },
    });
    const forms = app.get(FormService);
    const send = (who: ScopeContext, note: string, reason?: string) =>
      forms.saveAnswers(who, {
        items: [{ target: 'client', subjectId: id, formVersionId: form.id, answers: { note }, reason }],
      } as any);
    const supervisor = { ...leader, userId: agent.userId };

    await send(leader, 'as typed'); // response lost
    await send(supervisor, 'corrected', 'Spelling');
    const resent = await send(leader, 'as typed');

    expect(resent.results[0].status).toBe('rejected');
    expect((await forms.answersFor(leader, 'client', id)).saved?.answers).toEqual({ note: 'corrected' });
  });

  it('refuses records for a house moved to another team, and takes them when it comes back', async () => {
    const rec = record(randomUUID(), 'Interviewed before the move');
    await prisma.household.update({ where: { id: houseId }, data: { teamId: otherTeamId } });

    const refused = await push(agent, [rec]);
    expect(refused.results[0]).toMatchObject({ status: 'forbidden', code: 'HOUSEHOLD_OUT_OF_SCOPE' });

    await prisma.household.update({ where: { id: houseId }, data: { teamId } });
    const accepted = await push(agent, [rec]);
    expect(accepted.results[0]).toMatchObject({ status: 'ok' });
  });
});
