import { errorCode, errorMessage, errorStack } from './errors';

describe('error helpers', () => {
  it('errorMessage handles Error, message-bearing objects, and primitives', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage({ message: 'from object' })).toBe('from object');
    expect(errorMessage('plain string')).toBe('plain string');
    expect(errorMessage(undefined)).toBe('undefined');
    expect(errorMessage({ message: '' })).toBe('[object Object]');
  });

  it('errorStack returns the stack only when present', () => {
    const e = new Error('x');
    expect(errorStack(e)).toContain('Error: x');
    expect(errorStack('nope')).toBeUndefined();
    expect(errorStack(null)).toBeUndefined();
  });

  it('errorCode reads string codes only', () => {
    expect(errorCode({ code: 'P2002' })).toBe('P2002');
    expect(errorCode({ code: 42 })).toBeUndefined();
    expect(errorCode(null)).toBeUndefined();
  });
});
