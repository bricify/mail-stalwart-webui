// SPDX-License-Identifier: AGPL-3.0-only

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, apiFetchJson } from '@/services/api';
import {
  acknowledgeAlert,
  archiveDownload,
  EMPTY_FILTERS,
  getArchive,
  getDashboard,
  getMessages,
  getMessageTrace,
  getDomainHealth,
  getOperations,
  listQuery,
  saveConfig,
  saveOperationsBrand,
} from './api';
vi.mock('@/services/api', () => ({ apiFetch: vi.fn(), apiFetchJson: vi.fn() }));
beforeEach(() => vi.resetAllMocks());

describe('operations API boundary', () => {
  it('encodes filters and sends local date controls as UTC instants with bounded page sizes', () => {
    const query = new URLSearchParams(
      listQuery(
        {
          ...EMPTY_FILTERS,
          text: ' alice & bob ',
          from: 'sender@example.com',
          after: '2026-12-13',
          before: '2026-12-14',
        },
        -2,
        1000,
      ),
    );
    expect(query.get('text')).toBe('alice & bob');
    expect(query.get('from')).toBe('sender@example.com');
    expect(query.get('after')).toBe(new Date('2026-12-13T00:00:00').toISOString());
    expect(query.get('before')).toBe(new Date('2026-12-14T00:00:00').toISOString());
    expect(query.get('page')).toBe('0');
    expect(query.get('limit')).toBe('100');
    expect(query.has('status')).toBe(false);
    expect(() => listQuery({ ...EMPTY_FILTERS, after: 'not-a-date' }, 0)).toThrow('valid date');
  });
  it('preserves collection query cancellation and never queries current mailbox content as history', async () => {
    const signal = new AbortController().signal;
    vi.mocked(apiFetchJson).mockResolvedValue({ items: [], total: 0 });
    await getOperations('inbound', { ...EMPTY_FILTERS, status: 'failed' }, 2, signal);
    expect(apiFetchJson).toHaveBeenCalledWith(
      expect.stringMatching(/^\/api\/operations\/inbound\?.*page=2.*status=failed/),
      { signal },
    );
  });
  it('uses authenticated fetch for audited EML downloads and propagates denied access', async () => {
    const eml = new Blob(['From: a@example.com\r\n\r\nMessage'], { type: 'message/rfc822' });
    vi.mocked(apiFetch).mockResolvedValue(new Response(eml));
    expect(await (await archiveDownload('entry/a')).text()).toContain('From:');
    expect(apiFetch).toHaveBeenCalledWith('/api/operations/archive/entry%2Fa/download');
    vi.mocked(apiFetch).mockRejectedValue(new Error('Forbidden'));
    await expect(archiveDownload('entry/a')).rejects.toThrow('Forbidden');
  });
  it('keeps sensitive archive reads authenticated and encodes identifiers', async () => {
    const signal = new AbortController().signal;
    await getArchive('id?#', signal);
    expect(apiFetchJson).toHaveBeenCalledWith('/api/operations/archive/id%3F%23', { signal });
    await acknowledgeAlert('id/a');
    expect(apiFetchJson).toHaveBeenLastCalledWith('/api/operations/alerts/id%2Fa/ack', { method: 'POST' });
  });
  it('persists the whole current configuration, including rules not edited on the retention page', async () => {
    const config = {
      historyDays: 90,
      auditDays: 365,
      archiveDays: 365,
      archiveEnabled: false,
      alertRules: [
        {
          id: 'rule',
          name: 'Queue',
          kind: 'queueBacklog' as const,
          threshold: 3,
          windowMinutes: 5,
          cooldownMinutes: 10,
          enabled: true,
        },
      ],
    };
    vi.mocked(apiFetchJson).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(config);
    expect(await saveConfig(config)).toEqual(config);
    expect(apiFetchJson).toHaveBeenNthCalledWith(
      1,
      '/api/operations/config',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify(config) }),
    );
  });
});

it('reads canonical brand configuration after the backend acknowledges a successful save', async () => {
  const brand = {
    displayName: 'Bricify Mail',
    logo: null,
    logoDark: null,
    icon: null,
    accentColor: '#2563eb',
    accentColorDark: '#60a5fa',
    colorScheme: 'auto' as const,
    footerText: '',
    cookieNotice: '',
  };
  vi.mocked(apiFetchJson).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(brand);
  expect(await saveOperationsBrand(brand)).toEqual(brand);
  expect(apiFetchJson).toHaveBeenLastCalledWith('/api/operations/branding', { signal: undefined });
});

it('sends the transportAccepted enum unchanged instead of a display label or delivered status', () => {
  const query = new URLSearchParams(listQuery({ ...EMPTY_FILTERS, status: 'transportAccepted' }, 0));
  expect(query.get('status')).toBe('transportAccepted');
});

it('preserves exact dashboard and trace boundaries without rounding to local dates', async () => {
  const signal = new AbortController().signal;
  const window = { after: 1797200011, before: 1797201011, timezoneOffset: 480, bucket: 'hour' as const };
  await getDashboard(signal, window);
  expect(apiFetchJson).toHaveBeenLastCalledWith(
    '/api/operations/dashboard?after=1797200011&before=1797201011&timezoneOffset=480&bucket=hour',
    { signal },
  );
  const query = new URLSearchParams(
    listQuery(
      {
        ...EMPTY_FILTERS,
        after: '2026-12-14T01:02:03Z',
        before: '1797201011',
        category: 'deliveryFailure',
        queueId: '123',
      },
      0,
    ),
  );
  expect(query.get('after')).toBe('2026-12-14T01:02:03.000Z');
  expect(query.get('before')).toBe(new Date(1797201011 * 1000).toISOString());
  expect(query.get('queueId')).toBe('123');
  expect(query.get('category')).toBe('deliveryFailure');
});
it('keeps message summaries, exact timelines and DNS health authenticated and cancellable', async () => {
  const signal = new AbortController().signal;
  await getMessages({ ...EMPTY_FILTERS, direction: 'outbound' }, 1, signal);
  expect(apiFetchJson).toHaveBeenLastCalledWith('/api/operations/messages?page=1&limit=50&direction=outbound', {
    signal,
  });
  await getMessageTrace('12/a', signal);
  expect(apiFetchJson).toHaveBeenLastCalledWith('/api/operations/messages/12%2Fa', { signal });
  await getDomainHealth(signal);
  expect(apiFetchJson).toHaveBeenLastCalledWith('/api/operations/domain-health', { signal });
});
