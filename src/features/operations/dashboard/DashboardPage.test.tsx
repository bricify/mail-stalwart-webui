// SPDX-License-Identifier: AGPL-3.0-only

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DashboardPage } from '../DashboardPage';
import type { Dashboard } from '../api';

vi.mock('../access', () => ({ useOperationsAccess: () => ({ permitted: true, identity: 'dashboard-test' }) }));
const fixture: Dashboard = {
  coverageStart: 1797210000,
  received: 4,
  sent: 6,
  failed: 9,
  failedMessages: 1,
  failureEvents: 2,
  securityRejectedEvents: 7,
  inboundRejectedEvents: 2,
  securityFailureEvents: 3,
  storageFailureEvents: 1,
  otherRejectedEvents: 1,
  pending: 3,
  archived: 100,
  alerts: 0,
  unresolvedAlerts: 2,
  serverMemory: null,
  diskAvailableBytes: 36 * 1024 ** 3,
  window: { after: 1797200001, before: 1797286401, timezoneOffset: 480, bucket: 'hour' },
  series: [{ date: '2026-12-14', timestamp: 1797200001, received: 4, sent: 6, failed: 2 }],
  recentFailures: [
    {
      id: 'event',
      createdAt: 1797211111,
      queueId: '1234567',
      direction: 'inbound',
      subject: 'Held delivery',
      status: 'failed',
    },
  ],
  collector: null,
};

function render(data: Dashboard, error?: Error) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const queryKey = ['operations', 'dashboard-test', 'dashboard', '24h', 'shanghai'];
  client.setQueryData(queryKey, data);
  if (error) client.getQueryCache().find({ queryKey })!.setState({ status: 'error', error });
  const output = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/?range=24h&timezone=shanghai']}>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  client.clear();
  return output;
}

describe('dashboard operating contract', () => {
  it('separates failed messages, failure events, other rejected events and unresolved alerts', () => {
    const output = render(fixture);
    expect(output).toContain('Mail with failed attempts: 1. View history');
    expect(output).toContain('2 delivery failure events');
    expect(output).toContain('7 non-delivery failure events. View events');
    expect(output).toContain('Unresolved alerts: 2');
    expect(output).toContain('A later retry may succeed'.toLowerCase());
    expect(output).not.toContain('success rate:');
  });
  it('keeps precise instant filters on cross-direction failure events and opens the exact inbound queue trace', () => {
    const output = render(fixture);
    const after = encodeURIComponent(new Date(fixture.window!.after * 1000).toISOString());
    expect(output).toContain(`OperationsEvents?after=${after}`);
    expect(output).toContain('category=deliveryFailure');
    expect(output).toContain('category=nonDeliveryFailure');
    expect(output).toContain('InboundHistory?selected=1234567&amp;queueId=1234567&amp;mode=messages');
  });
  it('does not turn missing collector and resource data into healthy status or zero measurements', () => {
    const output = render(fixture);
    expect(output).toContain('Collector status unavailable');
    expect(output).not.toContain('Collector current');
    expect(output).toContain('36 GiB');
    expect(output).toContain('Data coverage and metric definitions');
  });
  it('places compact mobile health and actionable queue/alert counts before business metrics and the chart', () => {
    const output = render(fixture);
    const summaryStart = output.indexOf('aria-label="Current operations summary"');
    const summaryEnd = output.indexOf('</section>', summaryStart);
    const summary = output.slice(summaryStart, summaryEnd);
    expect(summary).toContain('xl:hidden');
    expect(summary).toContain('href="/Management/x:QueuedMessage"');
    expect(summary).toContain('href="/Management/CustomComponent/OperationsAlerts"');
    expect(summary).toContain('Collector status unavailable');
    expect(summaryStart).toBeLessThan(output.indexOf('id="period-summary-title"'));
    expect(summaryStart).toBeLessThan(output.indexOf('id="activity-title"'));
  });
  it('keeps stale collector and refresh failures visible in the mobile summary', () => {
    const stale = render({ ...fixture, collector: { updatedAt: 1, status: 'running' } });
    const failedRefresh = render(
      { ...fixture, collector: { updatedAt: Math.floor(Date.now() / 1000), status: 'running' } },
      new Error('Network unavailable'),
    );
    for (const [output, message] of [
      [stale, 'Collector data is stale'],
      [failedRefresh, 'Refresh failed · showing previous data'],
    ]) {
      const summaryStart = output.indexOf('aria-label="Current operations summary"');
      const summary = output.slice(summaryStart, output.indexOf('</section>', summaryStart));
      expect(summary).toContain(message);
      expect(summary).toContain('bg-warning');
      expect(summary).not.toContain('bg-success');
    }
  });
  it('separates inbound, security and storage failures and retains the pending acknowledgement count', () => {
    const output = render(fixture);
    for (const category of ['inboundRejection', 'securityFailure', 'storageFailure', 'otherFailure'])
      expect(output).toContain(`category=${category}`);
    expect(output).toContain('Inbound rejections');
    expect(output).toContain('Security / authentication');
    expect(output).toContain('Storage errors');
    expect(output).toContain('0 awaiting acknowledgement');
    expect(output).toContain('Unresolved alerts: 2');
  });
});
