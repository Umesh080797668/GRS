import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { HouseholdService } from './household.service';
import { UserRole } from '../common/scope/scope.types';

/** A secretary assigned to a team but to no GN division. */
const secretary = { userId: 'u1', role: UserRole.cdc_secretary, teamId: 't1' };

const make = (teamId: string) => {
  const house = { id: 'h1', gnId: 'g9', teamId, visitStatus: 'completed', deletedAt: null };
  const prisma: any = {
    household: {
      findUnique: jest.fn().mockResolvedValue(house),
      update: jest.fn().mockResolvedValue(house),
    },
  };
  return { svc: new HouseholdService(prisma, {} as any), prisma };
};

describe('team-only secretary scope', () => {
  it('cannot reopen or finish another team’s house', async () => {
    const { svc, prisma } = make('t2');
    await expect(svc.reopenHousehold(secretary, 'h1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.finishHousehold(secretary, 'h1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.household.update).not.toHaveBeenCalled();
  });

  it('can still reopen their own team’s house', async () => {
    const { svc, prisma } = make('t1');
    await svc.reopenHousehold(secretary, 'h1');
    expect(prisma.household.update).toHaveBeenCalled();
  });
});

it('rejects a blank leader name and an inverted age range', async () => {
  const { svc } = make('t1');
  const admin = { userId: 'a', role: UserRole.super_admin };
  const base = { gnId: 'g9', houseNo: '1', houseLeaderName: 'A B' };
  await expect(svc.createHousehold(admin, { ...base, houseLeaderName: '  ' })).rejects.toBeInstanceOf(BadRequestException);
  await expect(svc.createHousehold(admin, { ...base, ageGroupMin: 30, ageGroupMax: 20 })).rejects.toBeInstanceOf(BadRequestException);
});
