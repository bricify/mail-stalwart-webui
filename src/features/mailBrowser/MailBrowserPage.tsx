// SPDX-License-Identifier: AGPL-3.0-only

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePermissionCheckers } from '@/hooks/usePermissions';
import { useAuthStore } from '@/stores/authStore';
import { errorMessage } from '@/lib/jmapErrors';
import { apiFetch } from '@/services/api';
import { indexedMailLinks } from './links';
import {
  mailAccounts,
  mailDateInstant,
  createMailPager,
  mailContent,
  PAGE_SIZE,
  type MailFilters,
  type MailMessage,
  type Address,
  type MailPart,
  type MailProgress,
} from './api';

const EMPTY_FILTERS: MailFilters = { text: '', from: '', to: '', after: '', before: '' };
const FILTER_KEYS = ['text', 'from', 'to', 'after', 'before'] as const;
const formatAddresses = (addresses: Address[] | null | undefined) =>
  addresses?.map((address) => (address.name ? `${address.name} <${address.email}>` : address.email)).join(', ') || '—';

export function MailBrowserPage() {
  const { hasPermission } = usePermissionCheckers();
  const permitted = ['impersonate', 'sysAccountQuery', 'sysAccountGet', 'jmapEmailQuery', 'jmapEmailGet'].every(
    hasPermission,
  );
  const identity = useAuthStore((state) => state.primaryAccountId);
  const [params, setParams] = useSearchParams();
  const filterKey = JSON.stringify(Object.fromEntries(FILTER_KEYS.map((key) => [key, params.get(key) ?? ''])));
  const filters = useMemo(() => JSON.parse(filterKey) as MailFilters, [filterKey]);
  const [draftState, setDraft] = useState({ key: filterKey, value: filters });
  const draft = draftState.key === filterKey ? draftState.value : filters;
  const accountId = params.get('account') ?? '';
  const requestedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage - 1 : 0;
  const selectedId = params.get('selected') ?? '';
  const selectedAccount = params.get('selectedAccount') ?? '';
  const [epoch, setEpoch] = useState(0);
  const [progress, setProgress] = useState<MailProgress>({ completed: 0, total: 0 });
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [tab, setTab] = useState<'content' | 'headers'>('content');
  const accounts = useQuery({
    queryKey: ['mail-browser', identity, 'accounts'],
    enabled: permitted,
    queryFn: ({ signal }) => mailAccounts(signal),
  });
  const accountList = useMemo(
    () => accounts.data?.filter((account) => !accountId || account.id === accountId) ?? [],
    [accounts.data, accountId],
  );
  const snapshot = useMemo(
    () => ({ accounts: accountList, filters, epoch, identity }),
    [accountList, filters, epoch, identity],
  );
  const pager = useMemo(() => createMailPager(snapshot.accounts, snapshot.filters), [snapshot]);
  const messages = useQuery({
    queryKey: ['mail-browser', identity, accountList, filters, page, epoch],
    enabled: permitted && accounts.isSuccess,
    queryFn: ({ signal }) => pager(page, signal, setProgress),
    staleTime: Infinity,
  });
  const selected =
    selectedId && selectedAccount
      ? (messages.data?.messages.find(
          (message) => message.id === selectedId && message.accountId === selectedAccount,
        ) ??
        ({
          id: selectedId,
          accountId: selectedAccount,
          accountName: accounts.data?.find((account) => account.id === selectedAccount)?.name ?? selectedAccount,
          subject: '',
          receivedAt: '',
          from: null,
          to: null,
          preview: '',
          hasAttachment: false,
        } satisfies MailMessage))
      : null;
  const content = useQuery({
    queryKey: ['mail-content', identity, selectedAccount, selectedId],
    enabled: permitted && !!selected,
    queryFn: ({ signal }) => mailContent(selected!, signal),
  });
  function updateParams(update: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(update)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }
  async function download(part: MailPart) {
    if (!selected) return;
    setError('');
    setDownloading(true);
    try {
      const response = await apiFetch(
        `/jmap/download/${encodeURIComponent(selected.accountId)}/${encodeURIComponent(part.blobId)}/${encodeURIComponent(part.name || 'attachment')}?type=application%2Foctet-stream`,
      );
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = part.name || 'attachment';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setDownloading(false);
    }
  }
  if (!permitted)
    return <p role="alert">You need account listing, impersonation and email read permissions to view server mail.</p>;
  const detail = content.data;
  const indexedLinks = indexedMailLinks(detail?.messageId?.[0]);
  const bodyParts = detail?.textBody?.length ? detail.textBody : (detail?.htmlBody ?? []);
  const authHeaders =
    detail?.headers?.filter((header) => /^(authentication-results|received-spf|dkim-signature)$/i.test(header.name)) ??
    [];
  return (
    <div className="space-y-5 py-4">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-5">
        <div>
          <h1 className="page-title">All mail</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Current mailbox contents, including sent and received copies. Independent retained copies are in Archive.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link to="/Management/CustomComponent/MailArchive">Archive</Link>
          </Button>
          <Button
            variant="outline"
            disabled={messages.isFetching}
            onClick={() => {
              setEpoch((value) => value + 1);
              void accounts.refetch();
              if (selected) void content.refetch();
            }}
          >
            Refresh snapshot
          </Button>
        </div>
      </header>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            if (draft.after) mailDateInstant(draft.after);
            if (draft.before) mailDateInstant(draft.before);
          } catch (failure) {
            setError(errorMessage(failure));
            return;
          }
          if (draft.after && draft.before && mailDateInstant(draft.after) >= mailDateInstant(draft.before)) {
            setError('Before date must be later than from date (the before date is excluded).');
            return;
          }
          setError('');
          updateParams({ ...draft, page: null, selected: null, selectedAccount: null });
        }}
      >
        <label className="space-y-1 text-xs text-muted-foreground">
          Mailbox
          <select
            className="block h-10 max-w-64 rounded-md border bg-background px-3 text-sm text-foreground"
            value={accountId}
            onChange={(event) =>
              updateParams({ account: event.target.value, page: null, selected: null, selectedAccount: null })
            }
          >
            <option value="">All mailboxes</option>
            {accounts.data?.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        {FILTER_KEYS.map((key) => (
          <label key={key} className="space-y-1 text-xs text-muted-foreground">
            {{ text: 'Search', from: 'From', to: 'To', after: 'From date', before: 'Before date (exclusive)' }[key]}
            <Input
              className="w-44 text-foreground"
              type="text"
              placeholder={key === 'after' || key === 'before' ? 'Local date or exact timestamp' : undefined}
              value={draft[key]}
              onChange={(event) => setDraft({ key: filterKey, value: { ...draft, [key]: event.target.value } })}
            />
          </label>
        ))}
        <Button type="submit">Search</Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setDraft({ key: JSON.stringify(EMPTY_FILTERS), value: EMPTY_FILTERS });
            setError('');
            setParams({});
          }}
        >
          Clear
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">
        Results are globally ordered across mailboxes. Cached pages remain a browsing snapshot until refreshed; new mail
        may not appear yet. Filters and selected mail are preserved in this page URL.
      </p>
      {(error || accounts.error || messages.error) && (
        <p role="alert" className="text-sm text-destructive">
          {error || errorMessage(accounts.error ?? messages.error)}
        </p>
      )}
      {(accounts.isPending || messages.isFetching) && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading mail… {progress.total > 0 && `${progress.completed} / ${progress.total} mailboxes checked`}
        </p>
      )}
      <div className={selected ? 'grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_minmax(24rem,0.9fr)]' : ''}>
        <section className="min-w-0" aria-label="Mailbox messages">
          {messages.data && (
            <>
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b bg-muted/30">
                      {['Mailbox', 'From / to', 'Subject', 'Received'].map((label) => (
                        <th key={label} className="p-3 text-xs font-medium text-muted-foreground">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {messages.data.messages.map((message) => (
                      <tr
                        key={`${message.accountId}/${message.id}`}
                        className={`border-b align-top last:border-0 hover:bg-muted/50 ${message.id === selectedId && message.accountId === selectedAccount ? 'bg-muted/50' : ''}`}
                      >
                        <td className="p-3 text-xs">{message.accountName}</td>
                        <td className="max-w-xs break-all p-3 text-xs">
                          <p>{formatAddresses(message.from)}</p>
                          <p className="mt-1 text-muted-foreground">→ {formatAddresses(message.to)}</p>
                        </td>
                        <td className="min-w-48 max-w-md p-3">
                          <button
                            className="text-left font-medium hover:underline"
                            onClick={() => {
                              setTab('content');
                              setError('');
                              updateParams({ selected: message.id, selectedAccount: message.accountId });
                            }}
                          >
                            {message.subject || '(No subject)'}
                          </button>
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{message.preview}</p>
                          {message.hasAttachment && <span className="text-xs text-muted-foreground">Attachment</span>}
                        </td>
                        <td className="whitespace-nowrap p-3 text-xs text-muted-foreground">
                          {new Date(message.receivedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!messages.data.messages.length && (
                  <p className="py-10 text-center text-sm text-muted-foreground">No messages match these filters.</p>
                )}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{messages.data.total.toLocaleString()} mailbox messages</span>
                <div className="flex items-center gap-3">
                  <Button
                    variant="outline"
                    disabled={page === 0 || messages.isFetching}
                    onClick={() => updateParams({ page: String(page), selected: null, selectedAccount: null })}
                  >
                    Previous
                  </Button>
                  <span>Page {page + 1}</span>
                  <Button
                    variant="outline"
                    disabled={(page + 1) * PAGE_SIZE >= messages.data.total || messages.isFetching}
                    onClick={() => updateParams({ page: String(page + 2), selected: null, selectedAccount: null })}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </section>
        {selected && (
          <section
            aria-label="Message details"
            className="min-w-0 space-y-4 rounded-xl border p-4 2xl:sticky 2xl:top-4"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="break-words text-lg font-semibold">
                {detail?.subject || selected.subject || '(No subject)'}
              </h2>
              <Button variant="ghost" size="sm" onClick={() => updateParams({ selected: null, selectedAccount: null })}>
                Close
              </Button>
            </div>
            <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-2 text-xs">
              <dt className="text-muted-foreground">Mailbox</dt>
              <dd>{selected.accountName}</dd>
              <dt className="text-muted-foreground">From</dt>
              <dd className="break-all">{formatAddresses(detail?.from ?? selected.from)}</dd>
              <dt className="text-muted-foreground">To</dt>
              <dd className="break-all">{formatAddresses(detail?.to ?? selected.to)}</dd>
              {!!detail?.cc?.length && (
                <>
                  <dt>Cc</dt>
                  <dd className="break-all">{formatAddresses(detail.cc)}</dd>
                </>
              )}
              {!!detail?.bcc?.length && (
                <>
                  <dt>Bcc</dt>
                  <dd className="break-all">{formatAddresses(detail.bcc)}</dd>
                </>
              )}
              {detail?.messageId?.length && (
                <>
                  <dt>Message-ID</dt>
                  <dd className="break-all font-mono">{detail.messageId.join(', ')}</dd>
                </>
              )}
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={tab === 'content' ? 'secondary' : 'ghost'} onClick={() => setTab('content')}>
                Content
              </Button>
              <Button size="sm" variant={tab === 'headers' ? 'secondary' : 'ghost'} onClick={() => setTab('headers')}>
                Headers & authentication
              </Button>
              {detail?.blobId && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={downloading}
                  onClick={() =>
                    void download({
                      blobId: detail.blobId!,
                      partId: '',
                      type: 'message/rfc822',
                      size: 0,
                      name: `${selected.id}.eml`,
                    })
                  }
                >
                  Download EML
                </Button>
              )}
              {indexedLinks && (
                <>
                  <Button size="sm" variant="outline" asChild>
                    <Link to={indexedLinks.archive}>Find archive by Message-ID</Link>
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link to={indexedLinks.history}>Find delivery history by Message-ID</Link>
                  </Button>
                </>
              )}
              {detail?.subject && (
                <Button size="sm" variant="outline" asChild>
                  <Link to={`/Management/CustomComponent/MailArchive?text=${encodeURIComponent(detail.subject)}`}>
                    Search archive by subject
                  </Link>
                </Button>
              )}
            </div>
            {indexedLinks && (
              <p className="text-xs text-muted-foreground">
                Exact links use retained Message-ID indexes. Older unindexed records may return no matches; subject
                search remains available.
              </p>
            )}
            {content.isPending && <p role="status">Loading message…</p>}
            {content.error && (
              <p role="alert" className="text-destructive">
                {errorMessage(content.error)}
              </p>
            )}
            {tab === 'headers' ? (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Headers are declarations from this stored mailbox copy, not a fresh independent authentication check.
                  Sent copies may precede the relay’s changes. Missing Bcc headers do not prove there were no blind
                  recipients.
                </p>
                {authHeaders.length > 0 && (
                  <div className="space-y-2 rounded-lg bg-muted p-3">
                    <h3 className="text-sm font-medium">Recorded authentication headers</h3>
                    {authHeaders.map((header, index) => (
                      <pre key={index} className="whitespace-pre-wrap break-all text-xs">
                        {header.name}: {header.value}
                      </pre>
                    ))}
                  </div>
                )}
                <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-3 text-xs">
                  {detail?.headers?.map((header) => `${header.name}: ${header.value}`).join('\n') ||
                    'No stored headers are available.'}
                </pre>
              </div>
            ) : (
              <div className="max-h-[36rem] space-y-3 overflow-auto">
                {bodyParts.map((part) => {
                  const body = detail?.bodyValues?.[part.partId];
                  return (
                    <div key={part.partId}>
                      {part.type === 'text/html' ? (
                        <iframe
                          title="Email body"
                          sandbox=""
                          referrerPolicy="no-referrer"
                          className="h-96 w-full rounded-md bg-background"
                          srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">${body?.value ?? ''}`}
                        />
                      ) : (
                        <pre className="whitespace-pre-wrap break-words font-sans text-sm">{body?.value}</pre>
                      )}
                      {body?.isTruncated && (
                        <p role="status" className="text-xs text-muted-foreground">
                          Message body is truncated. Download EML for complete content.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {!!detail?.attachments?.length && (
              <div className="space-y-2 border-t pt-3">
                <h3 className="text-sm font-medium">Attachments</h3>
                {detail.attachments.map((part) => (
                  <Button
                    key={part.partId}
                    variant="outline"
                    className="h-auto max-w-full whitespace-normal break-all text-left"
                    disabled={downloading}
                    onClick={() => void download(part)}
                  >
                    {part.name || 'Download attachment'} ({(part.size / 1024).toFixed(1)} KB)
                  </Button>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Privileged message reads and downloads are audited. Viewing does not change read flags.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
