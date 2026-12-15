// SPDX-License-Identifier: AGPL-3.0-only

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { DomainHealthPage } from './DomainHealthPage';
import { DashboardPage } from './DashboardPage';
import { OperationsPage } from './OperationsPage';
import { OperationsSettingsPage } from './OperationsSettingsPage';
import { BrandSettingsPage } from './BrandSettingsPage';
import { EMPTY_FILTERS, type Dashboard, type OperationsConfig, type OperationsBrand } from './api';

const access = vi.hoisted(() => ({ permitted: true, identity: 'operator', canConfigure: true, canBrand: true }));
vi.mock('./access', () => ({ useOperationsAccess: () => access }));
const config: OperationsConfig = {
  historyDays: 90,
  auditDays: 365,
  archiveDays: 365,
  archiveEnabled: false,
  alertRules: [],
};
const brand: OperationsBrand = {
  displayName: 'Bricify Mail',
  logo: null,
  logoDark: null,
  icon: null,
  accentColor: '#2563eb',
  accentColorDark: '#60a5fa',
  colorScheme: 'auto',
  footerText: '',
  cookieNotice: '',
};
function render(page: ReactNode, fixtures: [unknown[], unknown][]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const [key, data] of fixtures) client.setQueryData(key, data);
  const router = createMemoryRouter([
    { path: '*', element: <QueryClientProvider client={client}>{page}</QueryClientProvider> },
  ]);
  const output = renderToStaticMarkup(<RouterProvider router={router} />);
  client.clear();
  router.dispose();
  return output;
}
const dashboard: Dashboard = {
  coverageStart: 1797120000,
  received: 5,
  sent: 2,
  failed: 1,
  pending: 0,
  archived: 7,
  alerts: 0,
  series: [{ date: '2026-12-13', received: 5, sent: 2, failed: 1 }],
  recentFailures: [],
  truncated: true,
  collectionWarnings: ['Collector heartbeat is stale.'],
  failedUnit: 'events',
  sentUnit: 'authenticated submissions',
  serverMemory: null,
  diskAvailableBytes: 1024 ** 3,
  collector: { updatedAt: 1797120000 },
};
beforeEach(() => {
  access.permitted = true;
  access.canConfigure = true;
  access.canBrand = true;
});
describe('operations rendering against backend response shapes', () => {
  it('makes bounded coverage, collector health and metric units visible without substituting unavailable metrics', () => {
    const output = render(<DashboardPage />, [[['operations', 'operator', 'dashboard', 'today', 'local'], dashboard]]);
    expect(output).toContain('Recorded since');
    expect(output).not.toContain('1970');
    expect(output).toContain('Totals may be incomplete');
    expect(output).toContain('Collector heartbeat is stale.');
    expect(output).toContain('Authenticated submissions');
    expect(output).toContain('Mail with failed attempts');
    expect(output).toContain('Server memory');
    expect(output).toContain('—');
    expect(output).toContain('View chart data');
    expect(output).toContain('Hourly');
    expect(output).toContain('Asia/Shanghai');
  });
  it('announces disabled archive capture and distinguishes retained copies from live mailbox mail', () => {
    const output = render(
      <OperationsPage viewName="CustomComponent/MailArchive" section="Management" objectId={null} />,
      [
        [
          ['operations', 'operator', 'archive', EMPTY_FILTERS, 0],
          { items: [], total: 0, page: 0, limit: 50, coverageStart: 1797120000 },
        ],
        [['operations', 'operator', 'config'], config],
      ],
    );
    expect(output).toContain('Capture is disabled. New messages are not being archived');
    expect(output).toContain('No archived messages match these filters.');
    expect(output).toContain('retained separately from live mailboxes');
    expect(output).toContain('placeholder="Address, subject or body"');
  });
  it('renders telemetry strings as text and allows resolved alert filtering', () => {
    const output = render(
      <OperationsPage viewName="CustomComponent/OperationsAlerts" section="Management" objectId={null} />,
      [
        [
          ['operations', 'operator', 'alerts', EMPTY_FILTERS, 0],
          {
            items: [
              {
                id: 'alert',
                createdAt: 1797120000,
                name: '<img src=x onerror=alert(1)>',
                kind: 'lowDiskSpace',
                status: 'resolved',
                threshold: 1024 ** 3,
                value: 100,
              },
            ],
            total: 1,
            page: 0,
            limit: 50,
            coverageStart: 1797120000,
          },
        ],
      ],
    );
    expect(output).toContain('&lt;img');
    expect(output).not.toContain('<img src="x"');
    expect(output).toContain('value="resolved"');
    expect(output).toContain('Low disk space');
    expect(output).not.toContain('>Acknowledge<');
  });
  it('displays retention changes as applying only to new records and enforces read-only settings', () => {
    access.canConfigure = false;
    const output = render(
      <OperationsSettingsPage viewName="CustomComponent/OperationsRetention" section="Settings" objectId={null} />,
      [[['operations', 'operator', 'config'], config]],
    );
    expect(output).toContain('Retention changes apply to new records.');
    expect(output).toContain('Existing records keep their original expiry.');
    expect(output).toContain('<fieldset disabled=""');
    expect(output).toContain('Read-only.');
  });
  it('exposes the independently stored brand identity and protects save controls without branding permission', () => {
    access.canBrand = false;
    const output = render(<BrandSettingsPage />, [[['operations', 'operator', 'branding-config'], brand]]);
    expect(output).toContain('value="Bricify Mail"');
    expect(output).toContain('Branding update permission');
    expect(output).toContain('image/png,image/jpeg,image/webp');
    expect(output).not.toContain('image/svg');
    expect(output).toContain('<fieldset');
    expect(output).toContain('disabled=""');
  });
  it('does not render mail data at all when the operations read gate fails', () => {
    access.permitted = false;
    const output = render(<DashboardPage />, [[['operations', 'operator', 'dashboard', 'today', 'local'], dashboard]]);
    expect(output).toContain('You need impersonation and account query permissions');
    expect(output).not.toContain('Mail activity');
  });
});

it('uses backend transport acceptance in both the delivery filter and the row label', () => {
  const output = render(
    <OperationsPage viewName="CustomComponent/OutboundHistory" section="Management" objectId={null} />,
    [
      [
        ['operations', 'operator', 'outbound', 'messages', { ...EMPTY_FILTERS, direction: 'outbound' }, 0],
        {
          items: [
            {
              id: 'transport',
              queueId: '123',
              direction: 'outbound',
              lastEventAt: 1797120000,
              eventCount: 1,
              archiveId: null,
              recipients: [{ address: 'recipient@example.test', status: 'transportAccepted', lastEventAt: 1797120000 }],
              createdAt: 1797120000,
              from: 'sender@example.test',
              to: ['recipient@example.test'],
              status: 'transportAccepted',
              event: 'delivery.delivered',
            },
          ],
          total: 1,
          page: 0,
          limit: 50,
          coverageStart: 1797120000,
        },
      ],
    ],
  );
  expect(output).toContain('<option value="transportAccepted">Transport accepted</option>');
  expect(output).toContain('>Transport accepted</span>');
  expect(output).not.toContain('<option value="delivered">');
  expect(output).not.toContain('>Delivered<');
});

it('distinguishes DNS observations, monitoring policy and disconnected integrations', () => {
  const output = render(<DomainHealthPage />, [
    [
      ['operations', 'operator', 'domain-health'],
      {
        checkedAt: 1797120000,
        truncated: true,
        scope: 'DNS observation',
        domains: [
          {
            domain: 'example.test',
            checkedAt: 1797120000,
            checks: [
              {
                type: 'dkim',
                name: 'test._domainkey.example.test',
                status: 'unknown',
                expected: ['<script>bad</script>'],
                observed: [],
                details: 'Resolver timed out',
              },
              {
                type: 'dmarc',
                name: '_dmarc.example.test',
                status: 'warning',
                expected: [],
                observed: ['v=DMARC1; p=none'],
                details: 'Monitoring policy',
              },
            ],
          },
        ],
      },
    ],
  ]);
  expect(output).toContain('Not verified');
  expect(output).toContain('Resolver timed out');
  expect(output).toContain('Review policy');
  expect(output).toContain('not your provider');
  expect(output).toContain('Some domains or selectors were not checked');
  expect(output).toContain('&lt;script&gt;');
  expect(output).not.toContain('<script>bad');
});
