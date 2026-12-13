// SPDX-License-Identifier: AGPL-3.0-only

import { jmapCall, jmapQueryAllAndGet, jmapQueryAndGet } from '@/services/jmap/client';
import type { JmapGetResponse } from '@/types/jmap';

export interface MailAccount {
  id: string;
  name: string;
}
export interface Address {
  name?: string;
  email: string;
}
export interface MailPart {
  partId: string;
  blobId: string;
  name?: string;
  type: string;
  size: number;
}
export interface MailMessage {
  id: string;
  accountId: string;
  accountName: string;
  subject: string;
  receivedAt: string;
  from: Address[] | null;
  to: Address[] | null;
  preview: string;
  hasAttachment: boolean;
}
export interface MailContent extends MailMessage {
  textBody: MailPart[];
  htmlBody: MailPart[];
  attachments: MailPart[];
  bodyValues: Record<string, { value: string; isTruncated: boolean }>;
}
export interface MailFilters {
  text: string;
  from: string;
  to: string;
  after: string;
  before: string;
}
export const PAGE_SIZE = 50;

export async function mailAccounts(signal: AbortSignal): Promise<MailAccount[]> {
  const { list } = await jmapQueryAllAndGet('x:Account', {}, ['id', '@type', 'name'], { signal });
  return list
    .filter((account) => account['@type'] === 'User' || account['@type'] === 'Group')
    .map((account) => ({ id: String(account.id), name: String(account.name) }));
}

export async function mailPage(accounts: MailAccount[], filters: MailFilters, page: number, signal: AbortSignal) {
  const filter: Record<string, string> = {};
  for (const key of ['text', 'from', 'to'] as const) if (filters[key].trim()) filter[key] = filters[key].trim();
  if (filters.after) filter.after = new Date(`${filters.after}T00:00:00`).toISOString();
  if (filters.before) filter.before = new Date(`${filters.before}T00:00:00`).toISOString();
  const needed = (page + 1) * PAGE_SIZE;
  const messages: MailMessage[] = [];
  let total = 0;
  // Each mailbox contributes its newest N candidates. Their union contains the global newest N.
  // Sequential account queries keep request concurrency bounded on large installations.
  for (const account of accounts) {
    let position = 0;
    while (position < needed) {
      signal.throwIfAborted();
      const result = await jmapQueryAndGet(
        'Email',
        {
          filter,
          sort: [{ property: 'receivedAt', isAscending: false }],
          position,
          limit: Math.min(100, needed - position),
          calculateTotal: true,
        },
        ['id', 'subject', 'receivedAt', 'from', 'to', 'preview', 'hasAttachment'],
        { accountId: account.id, signal },
      );
      if (typeof result.query.total !== 'number') throw new Error('The server did not return a mailbox total.');
      if (position === 0) total += result.query.total;
      const byId = new Map(result.list.map((message) => [message.id, message]));
      for (const id of result.query.ids) {
        const message = byId.get(id);
        if (message)
          messages.push({ ...message, accountId: account.id, accountName: account.name } as unknown as MailMessage);
      }
      position += result.query.ids.length;
      if (!result.query.ids.length || position >= result.query.total) break;
    }
  }
  messages.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt) || a.accountId.localeCompare(b.accountId));
  return { total, messages: messages.slice(page * PAGE_SIZE, needed) };
}

export async function mailContent(message: MailMessage, signal: AbortSignal): Promise<MailContent> {
  const result = await jmapCall<JmapGetResponse>(
    'Email/get',
    {
      accountId: message.accountId,
      ids: [message.id],
      properties: ['id', 'subject', 'from', 'to', 'receivedAt', 'textBody', 'htmlBody', 'bodyValues', 'attachments'],
      fetchAllBodyValues: true,
      maxBodyValueBytes: 1024 * 1024,
    },
    signal,
  );
  if (!result.list.length) throw new Error('This message is no longer available.');
  return { ...message, ...result.list[0] } as unknown as MailContent;
}
