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
  cc?: Address[] | null;
  bcc?: Address[] | null;
  messageId?: string[];
  blobId?: string;
  headers?: { name: string; value: string }[];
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
export const MAX_MAIL_CANDIDATES = 100_000;
export const MAX_MAIL_SNAPSHOT_BYTES = 64 * 1024 * 1024;

export async function mailAccounts(signal: AbortSignal): Promise<MailAccount[]> {
  const { list } = await jmapQueryAllAndGet('x:Account', {}, ['id', '@type', 'name'], { signal });
  return list
    .filter((account) => account['@type'] === 'User' || account['@type'] === 'Group')
    .map((account) => ({ id: String(account.id), name: String(account.name) }));
}

export interface MailProgress {
  completed: number;
  total: number;
}

export function mailDateInstant(value: string): string {
  const date = /^\d+$/.test(value)
    ? new Date(Number(value) * 1000)
    : new Date(value.includes('T') ? value : `${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) throw new Error('Choose a valid date or exact ISO/Unix timestamp.');
  return date.toISOString();
}

/** Cached candidates belong to this query snapshot only; never mix identities or filters. */
export function createMailPager(accounts: MailAccount[], filters: MailFilters) {
  const filter: Record<string, string> = {};
  for (const key of ['text', 'from', 'to'] as const) if (filters[key].trim()) filter[key] = filters[key].trim();
  let validationError = '';
  try {
    if (filters.after) filter.after = mailDateInstant(filters.after);
    if (filters.before) filter.before = mailDateInstant(filters.before);
    if (filter.after && filter.before && filter.after >= filter.before)
      validationError = 'Before date must be later than from date.';
  } catch (error) {
    validationError = error instanceof Error ? error.message : 'Choose valid date bounds.';
  }
  const cache = new Map<string, { messages: MailMessage[]; total: number; state: string }>();
  const bytesByAccount = new Map<string, number>();
  let snapshotBytes = 0;
  return async (page: number, signal: AbortSignal, onProgress?: (progress: MailProgress) => void) => {
    if (validationError) throw new Error(validationError);
    const needed = (page + 1) * PAGE_SIZE;
    if (
      !Number.isSafeInteger(page) ||
      page < 0 ||
      !Number.isSafeInteger(needed) ||
      needed * accounts.length > MAX_MAIL_CANDIDATES
    )
      throw new Error(
        'This global page exceeds the 100,000-candidate browsing budget. Choose a mailbox or narrow the filters; no partial results are shown.',
      );
    let cursor = 0;
    let completed = 0;
    onProgress?.({ completed, total: accounts.length });
    const worker = async () => {
      while (cursor < accounts.length) {
        const account = accounts[cursor++];
        signal.throwIfAborted();
        const previous = cache.get(account.id);
        const previousBytes = bytesByAccount.get(account.id) ?? 0;
        let candidateBytes = previousBytes;
        const candidate = previous
          ? { ...previous, messages: [...previous.messages] }
          : { messages: [] as MailMessage[], total: Infinity, state: '' };
        while (candidate.messages.length < Math.min(needed, candidate.total)) {
          signal.throwIfAborted();
          const result = await jmapQueryAndGet(
            'Email',
            {
              filter,
              sort: [{ property: 'receivedAt', isAscending: false }],
              position: candidate.messages.length,
              limit: Math.min(100, needed - candidate.messages.length),
              calculateTotal: true,
            },
            ['id', 'subject', 'receivedAt', 'from', 'to', 'preview', 'hasAttachment'],
            { accountId: account.id, signal },
          );
          if (typeof result.query.total !== 'number') throw new Error('The server did not return a mailbox total.');
          if (candidate.state && candidate.state !== result.query.queryState)
            throw new Error('Mailbox contents changed while paging. Refresh to start a new snapshot.');
          candidate.total = result.query.total;
          candidate.state = result.query.queryState;
          const byId = new Map(result.list.map((message) => [message.id, message]));
          for (const id of result.query.ids) {
            const message = byId.get(id);
            if (!message) throw new Error('A mailbox message disappeared. Refresh to start a new snapshot.');
            const candidateMessage = {
              ...message,
              accountId: account.id,
              accountName: account.name,
            } as unknown as MailMessage;
            candidateBytes += new TextEncoder().encode(JSON.stringify(candidateMessage)).byteLength;
            if (snapshotBytes - previousBytes + candidateBytes > MAX_MAIL_SNAPSHOT_BYTES)
              throw new Error(
                'This browsing snapshot exceeds 64 MiB. Choose a mailbox or narrow the filters; no partial results are shown.',
              );
            candidate.messages.push(candidateMessage);
          }
          if (!result.query.ids.length && candidate.messages.length < Math.min(needed, candidate.total))
            throw new Error('The mailbox query returned an incomplete page. Refresh and retry.');
        }
        signal.throwIfAborted();
        if (snapshotBytes - previousBytes + candidateBytes > MAX_MAIL_SNAPSHOT_BYTES)
          throw new Error(
            'This browsing snapshot exceeds 64 MiB. Choose a mailbox or narrow the filters; no partial results are shown.',
          );
        snapshotBytes += candidateBytes - previousBytes;
        bytesByAccount.set(account.id, candidateBytes);
        cache.set(account.id, candidate);
        onProgress?.({ completed: ++completed, total: accounts.length });
      }
    };
    // Each account contributes its newest N candidates before the global sort. Never slice per account.
    await Promise.all(Array.from({ length: Math.min(4, accounts.length) }, worker));
    signal.throwIfAborted();
    const messages = accounts.flatMap((account) => cache.get(account.id)!.messages);
    messages.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt) || a.accountId.localeCompare(b.accountId));
    return {
      total: accounts.reduce((sum, account) => sum + cache.get(account.id)!.total, 0),
      messages: messages.slice(page * PAGE_SIZE, needed),
    };
  };
}

export async function mailPage(accounts: MailAccount[], filters: MailFilters, page: number, signal: AbortSignal) {
  return createMailPager(accounts, filters)(page, signal);
}

export async function mailContent(message: MailMessage, signal: AbortSignal): Promise<MailContent> {
  const result = await jmapCall<JmapGetResponse>(
    'Email/get',
    {
      accountId: message.accountId,
      ids: [message.id],
      properties: [
        'id',
        'blobId',
        'subject',
        'from',
        'to',
        'cc',
        'bcc',
        'messageId',
        'headers',
        'receivedAt',
        'textBody',
        'htmlBody',
        'bodyValues',
        'attachments',
      ],
      fetchAllBodyValues: true,
      maxBodyValueBytes: 1024 * 1024,
    },
    signal,
  );
  if (!result.list.length) throw new Error('This message is no longer available.');
  return { ...message, ...result.list[0] } as unknown as MailContent;
}
