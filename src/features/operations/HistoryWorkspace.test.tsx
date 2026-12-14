// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { HistoryWorkspace, MessageTimeline } from './HistoryWorkspace';
import { EMPTY_FILTERS, type MessageSummary } from './api';
vi.mock('./access', () => ({ useOperationsAccess: () => ({ permitted: true, identity: 'operator' }) }));
const message: MessageSummary = {
  id: 'q',
  queueId: 'q',
  createdAt: 1797217200,
  lastEventAt: 1797217220,
  from: 'from@example.test',
  to: ['one@example.test', 'two@example.test'],
  subject: 'Mixed recipient results',
  direction: 'outbound',
  status: 'partial',
  recipients: [
    { address: 'one@example.test', status: 'transportAccepted', lastEventAt: 1797217220 },
    { address: 'two@example.test', status: 'deferred', lastEventAt: 1797217220 },
  ],
  eventCount: 12,
  archiveId: 'archive',
};
function render(child: React.ReactNode, entries: [unknown[], unknown][]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const [key, data] of entries) client.setQueryData(key, data);
  const output = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>{child}</MemoryRouter>
    </QueryClientProvider>,
  );
  client.clear();
  return output;
}
describe('message history and recipient evidence', () => {
  it('renders a single message row with separate recipient states instead of twelve event rows', () => {
    const output = render(<HistoryWorkspace direction="outbound" title="Outbound history" />, [
      [
        ['operations', 'operator', 'outbound', 'messages', { ...EMPTY_FILTERS, direction: 'outbound' }, 0],
        { items: [message], total: 1, page: 0, limit: 50, coverageStart: 1797210000 },
      ],
    ]);
    expect(output.match(/Mixed recipient results/g)).toHaveLength(1);
    expect(output).toContain('Transport accepted');
    expect(output).toContain('Deferred');
    expect(output).toContain('<option value="rejected">Rejected</option>');
    expect(output).toContain('12');
    expect(output).toContain('Technical events');
    expect(output).toContain('Pre-queue rejections');
    expect(output).toContain('1 messages');
  });
  it('keeps timeline evidence, incomplete collection notices and archive navigation visible', () => {
    const output = render(<MessageTimeline queueId="q" />, [
      [
        ['operations', 'operator', 'message-trace', 'q'],
        {
          message,
          recipients: message.recipients,
          events: [
            {
              id: 'event',
              createdAt: 1797217220,
              event: 'delivery.rcpt-to',
              details: '<script>not html</script>',
              status: 'transportAccepted',
            },
          ],
          archiveId: 'archive',
          truncated: true,
          coverageStart: 1797210000,
        },
      ],
    ]);
    expect(output).toContain('&lt;script&gt;not html&lt;/script&gt;');
    expect(output).toContain('Totals may be incomplete');
    expect(output).toContain('selected=archive');
    expect(output).toContain('Relay acceptance is not final mailbox delivery');
  });
});
