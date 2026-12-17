import { FieldEncryptionService } from '../common/crypto/field-encryption.service';
import { last4Digits } from '../common/crypto/pii-codec';

export type Phase = 'index' | 'encrypt' | 'rewrap';

export interface TableSpec {
  table: string;
  /** Encrypted columns, snake_case as in the database. */
  columns: string[];
  /** column -> blind-index column */
  blind: Record<string, string>;
  /** column -> last-4 column */
  last4: Record<string, string>;
}

export const TABLES: TableSpec[] = [
  {
    table: 'clients',
    columns: ['phone_raw', 'phone_e164', 'whatsapp_raw', 'whatsapp_e164'],
    blind: { phone_e164: 'phone_e164_bidx', whatsapp_e164: 'whatsapp_e164_bidx' },
    last4: { phone_e164: 'phone_last4' },
  },
  { table: 'profiles', columns: ['phone_e164'], blind: { phone_e164: 'phone_e164_bidx' }, last4: {} },
];

export type Row = Record<string, string | null>;

/**
 * What should change for one row in a phase. Returns the new values for the columns that
 * must be written (and nothing else), or null when the row is already correct.
 * Pure function: no database access, so it can be tested exhaustively.
 */
export function planRow(spec: TableSpec, row: Row, phase: Phase, svc: FieldEncryptionService): Row | null {
  const next: Row = {};
  const plainOf = (col: string): string | null => {
    const v = row[col];
    if (v === null || v === undefined || v === '') return null;
    return svc.isEncrypted(v) ? svc.decrypt(v) : v;
  };

  if (phase === 'index') {
    for (const [col, idxCol] of Object.entries(spec.blind)) {
      const plain = plainOf(col);
      if (plain !== null && !row[idxCol]) next[idxCol] = svc.phoneBlindIndex(plain);
    }
    for (const [col, l4Col] of Object.entries(spec.last4)) {
      const plain = plainOf(col);
      if (plain !== null && !row[l4Col]) next[l4Col] = last4Digits(plain);
    }
  } else if (phase === 'encrypt') {
    for (const col of spec.columns) {
      const v = row[col];
      if (v !== null && v !== undefined && v !== '' && !svc.isEncrypted(v)) next[col] = svc.encrypt(v);
    }
    // Make sure the indexes exist before the plaintext disappears.
    for (const [col, idxCol] of Object.entries(spec.blind)) {
      const plain = plainOf(col);
      if (plain !== null && !row[idxCol]) next[idxCol] = svc.phoneBlindIndex(plain);
    }
    for (const [col, l4Col] of Object.entries(spec.last4)) {
      const plain = plainOf(col);
      if (plain !== null && !row[l4Col]) next[l4Col] = last4Digits(plain);
    }
  } else if (phase === 'rewrap') {
    for (const col of spec.columns) {
      const v = row[col];
      if (v && svc.isEncrypted(v) && svc.needsRotation(v)) next[col] = svc.rewrap(v);
    }
  }
  return Object.keys(next).length > 0 ? next : null;
}
