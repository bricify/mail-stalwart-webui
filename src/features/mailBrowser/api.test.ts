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
