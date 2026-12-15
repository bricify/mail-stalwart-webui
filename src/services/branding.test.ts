// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from 'vitest';
import { parsePublicBrand } from './branding';

describe('public brand contract', () => {
  it('retains independent public notices and cache-versioned same-origin images', () => {
    const parsed = parsePublicBrand(
      {
        displayName: 'Bricify Mail',
        footerText: 'Company mail',
        cookieNotice: 'Session cookies are used to sign in.',
        logo: '/branding/image/logo?v=1234',
        icon: '/branding/image/icon?v=5678',
        style: { light: { primary: '#2563eb' }, dark: { primary: '#60a5fa' }, colorScheme: 'auto' },
      },
      'https://mail.example',
    );
    expect(parsed.displayName).toBe('Bricify Mail');
    expect(parsed.logo).toBe('https://mail.example/branding/image/logo?v=1234');
    expect(parsed.footerText).toBe('Company mail');
    expect(parsed.cookieNotice).toContain('Session cookies');
    expect(parsed.style?.dark?.primary).toBe('#60a5fa');
  });
  it('rejects external images and invalid CSS values rather than allowing arbitrary style injection', () => {
    const parsed = parsePublicBrand(
      {
        logo: 'https://tracker.example/logo.png',
        logoDark: 'data:image/svg+xml;base64,AAA=',
        style: {
          light: { primary: '#fff;}' },
          dark: { primary: '#60a5fa', tint: 'url(https://tracker.example)' },
          colorScheme: 'arbitrary',
        },
      },
      'https://mail.example',
    );
    expect(parsed.logo).toBeNull();
    expect(parsed.logoDark).toBeNull();
    expect(parsed.style?.light).toBeNull();
    expect(parsed.style?.dark?.tint).toBeUndefined();
    expect(parsed.style?.colorScheme).toBeNull();
  });
});
