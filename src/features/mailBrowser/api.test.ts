// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { mailPage, mailContent, mailAccounts, type MailMessage } from './api';
import { jmapCall, jmapQueryAndGet, jmapQueryAllAndGet } from '@/services/jmap/client';

vi.mock('@/services/jmap/client', () => ({ jmapCall: vi.fn(), jmapQueryAndGet: vi.fn(), jmapQueryAllAndGet: vi.fn() }));
const filters = { text: '', from: '', to: '', after: '', before: '' };
const accounts = [
  { id: 'a', name: 'a@example.com' },
  { id: 'b', name: 'b@example.com' },
];
const signal = new AbortController().signal;

beforeEach(() => vi.resetAllMocks());
describe('server mail browsing', () => {
  it('merges mailboxes before slicing global pages and preserves tied mailbox order', async () => {
    vi.mocked(jmapQueryAndGet).mockImplementation(async (_type, query, _properties, options) => {
      const all = Array.from({ length: 80 }, (_, index) => ({
        id: String(index),
        receivedAt: `2026-12-13T00:${String(59 - Math.floor(index / 2)).padStart(2, '0')}:00Z`,
      }));
      const list = all.slice(query?.position ?? 0, (query?.position ?? 0) + (query?.limit ?? 100));
      return {
        query: {
          accountId: options!.accountId!,
          ids: list.map((item) => item.id),
          total: 80,
          position: query?.position ?? 0,
          queryState: 's',
          canCalculateChanges: false,
        },
        list,
      };
    });
    const first = await mailPage(accounts, filters, 0, signal);
    const second = await mailPage(accounts, filters, 1, signal);
    expect(first.total).toBe(160);
    expect(first.messages).toHaveLength(50);
    expect(second.messages).toHaveLength(50);
    const keys = [...first.messages, ...second.messages].map((message) => `${message.accountId}/${message.id}`);
    expect(new Set(keys).size).toBe(100);
    expect(first.messages[0].id).toBe('0');
    expect(first.messages[1].id).toBe('1');
  });

  it('fails the whole query when a mailbox is inaccessible instead of presenting incomplete results', async () => {
    vi.mocked(jmapQueryAndGet).mockRejectedValue(new Error('accountNotFound'));
    await expect(mailPage(accounts, filters, 0, signal)).rejects.toThrow('accountNotFound');
  });

  it('lists only user and group mailboxes', async () => {
    vi.mocked(jmapQueryAllAndGet).mockResolvedValue({
      ids: ['a', 'b', 'c'],
      list: [
        { id: 'a', '@type': 'User', name: 'alice' },
        { id: 'b', '@type': 'Group', name: 'team' },
        { id: 'c', '@type': 'Resource', name: 'room' },
      ],
    });
    expect(await mailAccounts(signal)).toEqual([
      { id: 'a', name: 'alice' },
      { id: 'b', name: 'team' },
    ]);
  });

  it('reads content from the selected mailbox without modifying email flags', async () => {
    vi.mocked(jmapCall).mockResolvedValue({ list: [{ id: 'message', textBody: [] }] });
    await mailContent({ id: 'message', accountId: 'b' } as MailMessage, signal);
    expect(jmapCall).toHaveBeenCalledWith(
      'Email/get',
      expect.objectContaining({ accountId: 'b', ids: ['message'], fetchAllBodyValues: true }),
      signal,
    );
    expect(jmapCall).toHaveBeenCalledTimes(1);
  });
});

it('reuses earlier mailbox candidates instead of refetching them on the next global page', async () => {
  const { createMailPager } = await import('./api');
  vi.mocked(jmapQueryAndGet).mockImplementation(async (_type, query, _properties, options) => {
    const list = Array.from({ length: Math.min(query!.limit!, 100 - query!.position!) }, (_, index) => ({
      id: String(query!.position! + index),
      receivedAt: `2026-12-${String(30 - Math.floor((query!.position! + index) / 10)).padStart(2, '0')}T00:00:00Z`,
    }));
    return {
      query: {
        accountId: options!.accountId!,
        ids: list.map((item) => item.id),
        total: 100,
        position: query!.position!,
        queryState: 'stable',
        canCalculateChanges: false,
      },
      list,
    };
  });
  const pager = createMailPager(accounts, filters);
  const first = await pager(0, signal);
  const second = await pager(1, signal);
  expect(first.messages).toHaveLength(50);
  expect(second.messages).toHaveLength(50);
  expect(vi.mocked(jmapQueryAndGet).mock.calls.map((call) => call[1]!.position)).toEqual([0, 0, 50, 50]);
  await pager(0, signal);
  expect(jmapQueryAndGet).toHaveBeenCalledTimes(4);
});

it('refuses to merge later pages from a changed mailbox snapshot', async () => {
  const { createMailPager } = await import('./api');
  vi.mocked(jmapQueryAndGet).mockImplementation(async (_type, query, _properties, options) => {
    const list = Array.from({ length: 50 }, (_, index) => ({
      id: String(query!.position! + index),
      receivedAt: '2026-12-14T00:00:00Z',
    }));
    return {
      query: {
        accountId: options!.accountId!,
        ids: list.map((item) => item.id),
        total: 100,
        position: query!.position!,
        queryState: query!.position ? 'changed' : 'original',
        canCalculateChanges: false,
      },
      list,
    };
  });
  const pager = createMailPager([accounts[0]], filters);
  await pager(0, signal);
  await expect(pager(1, signal)).rejects.toThrow('Mailbox contents changed');
});

it('bounds mailbox query concurrency and reports progress only for completed mailbox snapshots', async () => {
  const { createMailPager } = await import('./api');
  let active = 0;
  let peak = 0;
  vi.mocked(jmapQueryAndGet).mockImplementation(async (_type, _query, _properties, options) => {
    active++;
    peak = Math.max(peak, active);
    await Promise.resolve();
    active--;
    return {
      query: {
        accountId: options!.accountId!,
        ids: [],
        total: 0,
        position: 0,
        queryState: 'stable',
        canCalculateChanges: false,
      },
      list: [],
    };
  });
  const mailboxes = Array.from({ length: 9 }, (_, index) => ({ id: String(index), name: String(index) }));
  const progress = vi.fn();
  const result = await createMailPager(mailboxes, filters)(0, signal, progress);
  expect(peak).toBe(4);
  expect(result.total).toBe(0);
  expect(jmapQueryAndGet).toHaveBeenCalledTimes(9);
  expect(progress).toHaveBeenLastCalledWith({ completed: 9, total: 9 });
});

it('keeps exact global ordering for 100 mailboxes × 1,000 messages with bounded incremental reads', async () => {
  const { createMailPager } = await import('./api');
  const manyAccounts = Array.from({ length: 100 }, (_, index) => ({
    id: String(index).padStart(3, '0'),
    name: `user-${index}@example.test`,
  }));
  const positions = new Map<string, number[]>();
  let concurrent = 0;
  let peak = 0;
  let fetched = 0;
  vi.mocked(jmapQueryAndGet).mockImplementation(async (_type, query, _properties, options) => {
    concurrent++;
    peak = Math.max(peak, concurrent);
    await Promise.resolve();
    const accountId = options!.accountId!;
    const offset = query!.position!;
    positions.set(accountId, [...(positions.get(accountId) ?? []), offset]);
    const list = Array.from({ length: Math.min(query!.limit!, 1000 - offset) }, (_, index) => ({
      id: String(offset + index),
      receivedAt: new Date(Date.UTC(2026, 11, 14) - ((offset + index) * 100 + Number(accountId)) * 1000).toISOString(),
    }));
    fetched += list.length;
    concurrent--;
    return {
      query: {
        accountId,
        ids: list.map((item) => item.id),
        total: 1000,
        position: offset,
        queryState: 'snapshot',
        canCalculateChanges: false,
      },
      list,
    };
  });
  const pager = createMailPager(manyAccounts, filters);
  const started = performance.now();
  const first = await pager(0, signal);
  const second = await pager(1, signal);
  const third = await pager(2, signal);
  for (const result of [first, second, third]) expect(result.total).toBe(100_000);
  const actual = [...first.messages, ...second.messages, ...third.messages].map(
    (message) => `${message.accountId}/${message.id}`,
  );
  const expected = Array.from(
    { length: 150 },
    (_, index) => `${String(index % 100).padStart(3, '0')}/${Math.floor(index / 100)}`,
  );
  expect(actual).toEqual(expected);
  expect(peak).toBe(4);
  expect([...positions.values()].every((offsets) => JSON.stringify(offsets) === '[0,50,100]')).toBe(true);
  expect(fetched).toBe(15_000);
  const requests = vi.mocked(jmapQueryAndGet).mock.calls.length;
  await pager(1, signal);
  expect(jmapQueryAndGet).toHaveBeenCalledTimes(requests);
  expect(performance.now() - started).toBeLessThan(10_000);
});

it('refuses unbounded global deep links before requesting any mailbox data', async () => {
  const { createMailPager } = await import('./api');
  await expect(createMailPager(accounts, filters)(1_000_000, signal)).rejects.toThrow('100,000-candidate');
  expect(jmapQueryAndGet).not.toHaveBeenCalled();
});

it('turns malformed URL dates into a query error without throwing during render construction', async () => {
  const { createMailPager } = await import('./api');
  let pager!: ReturnType<typeof createMailPager>;
  expect(() => {
    pager = createMailPager(accounts, { ...filters, after: 'invalid' });
  }).not.toThrow();
  await expect(pager(0, signal)).rejects.toThrow('Choose a valid date');
  expect(jmapQueryAndGet).not.toHaveBeenCalled();
});

it('cancels in-flight mailbox workers without returning partial global results', async () => {
  const { createMailPager } = await import('./api');
  const aborter = new AbortController();
  vi.mocked(jmapQueryAndGet).mockImplementation(
    (_type, _query, _properties, options) =>
      new Promise((_resolve, reject) => {
        options!.signal!.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), {
          once: true,
        });
      }),
  );
  const progress = vi.fn();
  const manyAccounts = Array.from({ length: 100 }, (_, index) => ({ id: String(index), name: String(index) }));
  const pending = createMailPager(manyAccounts, filters)(0, aborter.signal, progress);
  expect(jmapQueryAndGet).toHaveBeenCalledTimes(4);
  aborter.abort();
  await expect(pending).rejects.toHaveProperty('name', 'AbortError');
  expect(jmapQueryAndGet).toHaveBeenCalledTimes(4);
  expect(progress).toHaveBeenCalledExactlyOnceWith({ completed: 0, total: 100 });
});
