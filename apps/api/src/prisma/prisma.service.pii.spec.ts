import { PrismaService } from './prisma.service';

describe('PrismaService (PII extension)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('returns a client with the model delegates, transactions and Nest lifecycle hooks', () => {
    process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/db';
    const svc: any = new PrismaService();
    expect(typeof svc.onModuleInit).toBe('function');
    expect(typeof svc.onModuleDestroy).toBe('function');
    expect(typeof svc.$transaction).toBe('function');
    expect(typeof svc.$queryRaw).toBe('function');
    expect(typeof svc.client.findMany).toBe('function');
    expect(typeof svc.profile.findUnique).toBe('function');
  });

  it('refuses to start when encryption is switched on without keys', () => {
    process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/db';
    process.env.FIELD_ENCRYPTION_ENABLED = 'true';
    process.env.NODE_ENV = 'production';
    delete process.env.DATA_ENCRYPTION_KEYS;
    delete process.env.BLIND_INDEX_KEY;
    expect(() => new PrismaService()).toThrow(/DATA_ENCRYPTION_KEYS and BLIND_INDEX_KEY/);
  });
});
