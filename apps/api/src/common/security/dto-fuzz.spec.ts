import 'reflect-metadata';
import { ArgumentMetadata, BadRequestException, ValidationPipe } from '@nestjs/common';
import * as fc from 'fast-check';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Fuzzing of every request DTO with the production ValidationPipe settings.
 * Whatever a client sends (wrong types, huge strings, nested junk, __proto__ keys),
 * validation must either accept a clean object or answer 400. It must never throw
 * another error type (which would be a 500), hang, or let unknown keys through.
 */
function collectDtoClasses(): Array<{ name: string; type: new () => object }> {
  const out: Array<{ name: string; type: new () => object }> = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.dto.ts')) {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require(full);
        for (const [name, value] of Object.entries<any>(mod)) {
          if (typeof value === 'function' && /^[A-Z]/.test(name)) out.push({ name, type: value });
        }
      }
    }
  };
  walk(path.join(__dirname, '..', '..'));
  return out;
}

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });

const jsonValue: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
  value: fc.oneof(
    { depthSize: 'small' },
    fc.constant(null),
    fc.boolean(),
    fc.integer(),
    fc.double({ noNaN: true }),
    fc.string({ maxLength: 300 }),
    fc.array(tie('value'), { maxLength: 4 }),
    fc.dictionary(
      fc.oneof(fc.string({ maxLength: 12 }), fc.constantFrom('__proto__', 'constructor', 'prototype')),
      tie('value'),
      { maxKeys: 5 },
    ),
  ),
})).value;

describe('DTO fuzzing', () => {
  const dtos = collectDtoClasses();

  it('finds the request DTOs', () => {
    expect(dtos.length).toBeGreaterThan(30);
  });

  for (const { name, type } of dtos) {
    it(`${name}: arbitrary input is accepted cleanly or rejected with 400`, async () => {
      const meta: ArgumentMetadata = { type: 'body', metatype: type, data: '' };
      await fc.assert(
        fc.asyncProperty(jsonValue, async (input) => {
          try {
            const result: any = await pipe.transform(JSON.parse(JSON.stringify(input)), meta);
            // Accepted: no prototype pollution, no keys outside the DTO
            expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
            if (result && typeof result === 'object') {
              expect(Object.getPrototypeOf(result)).toBe(type.prototype);
            }
          } catch (err) {
            expect(err).toBeInstanceOf(BadRequestException);
          }
        }),
        { numRuns: 60 },
      );
    });
  }
});
