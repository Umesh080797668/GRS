import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as fs from 'fs';
import * as path from 'path';
import { AppModule } from '../app.module';
import { canonicalize, findBreakingChanges } from './breaking-changes';

/**
 * Contract test. The committed openapi/openapi.json is the published API contract that
 * the dashboard client and the mobile app are generated/checked against.
 *
 *   - Any API change must be reflected in the snapshot (reviewed in the pull request).
 *   - Breaking changes fail unless the snapshot is regenerated on purpose:
 *       UPDATE_OPENAPI=1 npx jest src/openapi
 */
const SNAPSHOT = path.join(__dirname, '..', '..', 'openapi', 'openapi.json');

describe('OpenAPI contract', () => {
  let current: any;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    const config = new DocumentBuilder()
      .setTitle('GRS API')
      .setDescription('Global Research & Survey App API Specification')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    current = canonicalize(JSON.parse(JSON.stringify(SwaggerModule.createDocument(app, config))));
    await app.close();
  }, 60000);

  it('matches the committed snapshot (or reports exactly what changed)', () => {
    if (process.env.UPDATE_OPENAPI === '1') {
      fs.mkdirSync(path.dirname(SNAPSHOT), { recursive: true });
      fs.writeFileSync(SNAPSHOT, JSON.stringify(current, null, 2) + '\n');
      return;
    }
    expect(fs.existsSync(SNAPSHOT)).toBe(true);
    const committed = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
    const breaking = findBreakingChanges(committed, current);
    expect({ breaking }).toEqual({ breaking: [] });
    expect(current).toEqual(committed);
  });
});
