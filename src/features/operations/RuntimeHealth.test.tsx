// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { RuntimeHealth, type RuntimeHealthReport } from './RuntimeHealth';

describe('runtime health interpretation', () => {
  it('keeps internal listener certificate dates separate from public proxy validation', () => {
    const report: RuntimeHealthReport = {
      checkedAt: 100,
      domains: [],
      truncated: false,
      scope: '',
      tls: {
        checkedAt: 100,
        status: 'warning',
        truncated: false,
        scope: 'No TLS handshake or CA validation.',
        certificates: [
          {
            fingerprint: 'public-fingerprint',
            hostnames: ['*'],
            notBefore: 1,
            notAfter: 300,
            daysRemaining: 0,
            status: 'warning',
            details: 'Self-signed internal fallback.',
            selfSigned: true,
          },
        ],
      },
    };
    const output = renderToStaticMarkup(
      <MemoryRouter>
        <RuntimeHealth report={report} />
      </MemoryRouter>,
    );
    expect(output).toContain('Internal listener certificates');
    expect(output).toContain('Traefik or another reverse proxy');
    expect(output).toContain('Default / fallback');
    expect(output).toContain('No TLS handshake or CA validation.');
    expect(output).not.toContain('Public TLS is valid');
  });
  it('shows runtime transport settings without claiming dynamic selection or relay authentication passed', () => {
    const report: RuntimeHealthReport = {
      checkedAt: 100,
      domains: [],
      truncated: false,
      scope: '',
      routing: {
        checkedAt: 100,
        status: 'unknown',
        conditions: 1,
        defaultTarget: 'SMTPgo',
        truncated: false,
        branches: [{ order: 1, target: null, status: 'unknown', details: 'Dynamic expression not executed.' }],
        routes: [
          {
            name: 'SMTPgo',
            type: 'relay',
            host: 'mail.smtp2go.com',
            port: 465,
            implicitTls: true,
            certificateValidation: true,
            authenticationConfigured: true,
            status: 'pass',
            details: 'Credentials and authentication were not tested.',
          },
        ],
        scope: 'Live compiled targets; not recipient outcome.',
      },
    };
    const output = renderToStaticMarkup(
      <MemoryRouter>
        <RuntimeHealth report={report} />
      </MemoryRouter>,
    );
    expect(output).toContain('Dynamic target');
    expect(output).toContain('Not verified');
    expect(output).toContain('mail.smtp2go.com');
    expect(output).toContain('Implicit TLS');
    expect(output).toContain('Enabled when TLS is used');
    expect(output).toContain('Configured · credentials hidden');
    expect(output).toContain('authentication were not tested');
  });
});
