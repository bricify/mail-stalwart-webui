// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { MessageTimeline, HistoryWorkspace } from './HistoryWorkspace';
import { readOperationsFilters } from './historyQuery';
import type { ReactNode } from 'react';
vi.mock('./access', () => ({ useOperationsAccess: () => ({ permitted: true, identity: 'operator' }) }));
it('preserves authoritative server ordering for numeric IDs in the same second', () => {
  const trace = {
    message: { subject: 'ordered', from: 'a@example.org', to: [] },
    recipients: [],
    events: [
      {
        id: '9',
        createdAt: 100,
        event: 'delivery.attempt-start',
        details: 'first chronological event',
        status: 'info',
      },
      {
        id: '10',
        createdAt: 100,
        event: 'delivery.dsn-success',
        details: 'second chronological event',
        status: 'transportAccepted',
      },
    ],
    archiveId: null,
    coverageStart: 1,
  };
  const html = render(<MessageTimeline queueId="44" />, [[['operations', 'operator', 'message-trace', '44'], trace]]);
  expect(html.indexOf('first chronological event')).toBeLessThan(html.indexOf('second chronological event'));
});
function render(page: ReactNode, fixtures: [unknown[], unknown][], url = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const [key, data] of fixtures) client.setQueryData(key, data);
  const router = createMemoryRouter(
    [{ path: '*', element: <QueryClientProvider client={client}>{page}</QueryClientProvider> }],
    { initialEntries: [url] },
  );
  const html = renderToStaticMarkup(<RouterProvider router={router} />);
  client.clear();
  router.dispose();
  return html;
}
it('shows only retained recipient roles and transport evidence, never a guessed Bcc role', () => {
  const recipients = [
    {
      address: 'local@example.org',
      role: 'to',
      route: 'local',
      routeHost: 'localhost',
      status: 'transportAccepted',
      lastEventAt: 100,
    },
    {
      address: 'remote@example.org',
      role: 'cc',
      route: 'remote',
      routeHost: 'mail.smtp2go.com',
      status: 'transportAccepted',
      lastEventAt: 101,
    },
    { address: 'envelope@example.org', role: 'envelope', route: 'unknown', status: 'accepted', lastEventAt: 99 },
  ];
  const trace = {
    message: {
      subject: 'test',
      from: 'sender@example.org',
      to: recipients.map((r) => r.address),
      spanId: '7',
      messageId: 'Case@example.org',
    },
    recipients,
    events: [],
    archiveId: null,
    coverageStart: 1,
  };
  const html = render(<MessageTimeline queueId="42" />, [[['operations', 'operator', 'message-trace', '42'], trace]]);
  expect(html).toContain('Local transport');
  expect(html).toContain('Remote transport');
  expect(html).toContain('mail.smtp2go.com');
  expect(html).toContain('Envelope recipient');
  expect(html).toContain('Route not retained');
  expect(html).not.toContain('Bcc');
  expect(html).toContain('Case@example.org');
  expect(html).toContain('Submission span: 7');
});
it('keeps missing legacy header and route metadata explicit', () => {
  const trace = {
    message: { subject: 'legacy', from: 'sender@example.org', to: ['to@example.org'] },
    recipients: [{ address: 'to@example.org', status: 'accepted', lastEventAt: 1 }],
    events: [],
    archiveId: null,
    coverageStart: 1,
  };
  const html = render(<MessageTimeline queueId="43" />, [[['operations', 'operator', 'message-trace', '43'], trace]]);
  expect(html).toContain('Header role not retained');
  expect(html).toContain('Not indexed in this legacy history');
});
it('labels storage drilldown accurately and keeps exact identifier controls', () => {
  const filters = readOperationsFilters(new URLSearchParams('category=storageFailure'));
  const html = render(
    <HistoryWorkspace direction="events" title="Event history" />,
    [
      [
        ['operations', 'operator', 'events', 'events', filters, 0],
        { items: [], total: 0, page: 0, limit: 50, coverageStart: 1 },
      ],
    ],
    '/?category=storageFailure',
  );
  expect(html).toContain('Storage failures');
  expect(html).toContain('Exact Message-ID');
  expect(html).toContain('Exact span ID');
  expect(html).not.toContain('Event category: Delivery failure events');
});
