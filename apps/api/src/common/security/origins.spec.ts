import { allowedOrigins, isOriginAllowed } from './origins';

describe('origin matching', () => {
  const dash = 'https://grs.umeshbandara08.workers.dev';

  it('matches exact origins', () => {
    expect(isOriginAllowed(dash, [dash])).toBe(true);
    expect(isOriginAllowed('https://other.workers.dev', [dash])).toBe(false);
  });

  it('matches scheme-qualified wildcard patterns', () => {
    expect(isOriginAllowed(dash, ['https://*.workers.dev'])).toBe(true);
    expect(isOriginAllowed('https://app.grs.pages.dev', ['https://*.pages.dev'])).toBe(true);
  });

  it('never throws on a pattern without a scheme, and does not match it', () => {
    expect(() => isOriginAllowed(dash, ['*.workers.dev'])).not.toThrow();
    expect(isOriginAllowed(dash, ['*.workers.dev'])).toBe(false);
  });

  it('does not let a wildcard cross host boundaries', () => {
    const list = ['https://*.workers.dev'];
    expect(isOriginAllowed('https://evil.com/.workers.dev', list)).toBe(false);
    expect(isOriginAllowed('https://evil.com:443/x.workers.dev', list)).toBe(false);
    expect(isOriginAllowed('http://a.workers.dev', list)).toBe(false);
    expect(isOriginAllowed('https://workers.dev', list)).toBe(false);
  });

  it('drops a bare wildcard from the configured list', () => {
    expect(allowedOrigins({ CORS_ORIGINS: '*,https://a.example' } as any)).toEqual(['https://a.example']);
  });
});
