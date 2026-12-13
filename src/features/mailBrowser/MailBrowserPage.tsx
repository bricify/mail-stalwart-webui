// SPDX-License-Identifier: AGPL-3.0-only

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePermissionCheckers } from '@/hooks/usePermissions';
import { useAuthStore } from '@/stores/authStore';
import { errorMessage } from '@/lib/jmapErrors';
import { apiFetch } from '@/services/api';
import {
  mailAccounts,
  mailPage,
  mailContent,
  PAGE_SIZE,
  type MailFilters,
  type MailMessage,
  type Address,
  type MailPart,
} from './api';

const EMPTY_FILTERS: MailFilters = { text: '', from: '', to: '', after: '', before: '' };
const formatAddresses = (addresses: Address[] | null) =>
  addresses?.map((address) => (address.name ? `${address.name} <${address.email}>` : address.email)).join(', ') || '—';

export function MailBrowserPage() {
  const { hasPermission } = usePermissionCheckers();
  const permitted = ['impersonate', 'sysAccountQuery', 'sysAccountGet', 'jmapEmailQuery', 'jmapEmailGet'].every(
    hasPermission,
  );
  const identity = useAuthStore((state) => state.primaryAccountId);
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [accountId, setAccountId] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<MailMessage | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const accounts = useQuery({
    queryKey: ['mail-browser', identity, 'accounts'],
    enabled: permitted,
    queryFn: ({ signal }) => mailAccounts(signal),
  });
  const accountList = accounts.data?.filter((account) => !accountId || account.id === accountId) ?? [];
  const messages = useQuery({
    queryKey: ['mail-browser', identity, accountList, filters, page],
    enabled: permitted && accounts.isSuccess,
    queryFn: ({ signal }) => mailPage(accountList, filters, page, signal),
  });
  const content = useQuery({
    queryKey: ['mail-content', identity, selected?.accountId, selected?.id],
    enabled: permitted && !!selected,
    queryFn: ({ signal }) => mailContent(selected!, signal),
  });

  async function download(part: MailPart) {
    if (!selected) return;
    setDownloadError('');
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
    } catch (error) {
      setDownloadError(errorMessage(error));
    }
  }

  if (!permitted)
    return <p role="alert">You need account listing, impersonation and email read permissions to view server mail.</p>;
  const detail = content.data;
  const bodyParts = detail?.textBody?.length ? detail.textBody : (detail?.htmlBody ?? []);
  const failure = accounts.error ?? messages.error;

  return (
    <div className="space-y-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="page-title">All mail</h1>
        <Button
          variant="outline"
          onClick={() => {
            void accounts.refetch();
            void messages.refetch();
            if (selected) void content.refetch();
          }}
        >
          Refresh
        </Button>
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilters({ ...draft });
          setPage(0);
          setSelected(null);
        }}
      >
        <label className="space-y-1 text-sm">
          Mailbox
          <select
            className="block h-10 rounded-md border bg-background px-3"
            value={accountId}
            onChange={(event) => {
              setAccountId(event.target.value);
              setPage(0);
              setSelected(null);
            }}
          >
            <option value="">All mailboxes</option>
            {accounts.data?.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        {(['text', 'from', 'to', 'after', 'before'] as const).map((key) => (
          <label key={key} className="space-y-1 text-sm">
            {{ text: 'Search', from: 'From', to: 'To', after: 'From date', before: 'Before date' }[key]}
            <Input
              type={key === 'after' || key === 'before' ? 'date' : 'text'}
              value={draft[key]}
              onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
            />
          </label>
        ))}
        <Button type="submit">Search</Button>
      </form>
      {failure && (
        <p role="alert" className="text-destructive">
          {errorMessage(failure)}
        </p>
      )}
      {(accounts.isPending || messages.isFetching) && <p role="status">Loading mail…</p>}
      {messages.data && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b">
                  {['Mailbox', 'From', 'To', 'Subject', 'Received'].map((label) => (
                    <th key={label} className="p-3 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {messages.data.messages.map((message) => (
                  <tr key={`${message.accountId}/${message.id}`} className="border-b align-top hover:bg-muted/50">
                    <td className="p-3">{message.accountName}</td>
                    <td className="p-3">{formatAddresses(message.from)}</td>
                    <td className="p-3">{formatAddresses(message.to)}</td>
                    <td className="p-3">
                      <button
                        className="text-left underline-offset-4 hover:underline"
                        onClick={() => {
                          setSelected(message);
                          setDownloadError('');
                        }}
                      >
                        {message.subject || '(No subject)'}
                      </button>
                      {message.hasAttachment && <span className="ml-2 text-muted-foreground">Attachment</span>}
                    </td>
                    <td className="whitespace-nowrap p-3">{new Date(message.receivedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!messages.data.messages.length && <p className="py-8 text-muted-foreground">No messages found.</p>}
          </div>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{messages.data.total} mailbox messages</span>
            <div className="flex items-center gap-3">
              <Button variant="outline" disabled={page === 0 || messages.isFetching} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <span>Page {page + 1}</span>
              <Button
                variant="outline"
                disabled={(page + 1) * PAGE_SIZE >= messages.data.total || messages.isFetching}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
      {selected && (
        <section aria-label="Message details" className="space-y-3 border-t pt-5">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-xl font-semibold">{selected.subject || '(No subject)'}</h2>
            <Button variant="ghost" onClick={() => setSelected(null)}>
              Close
            </Button>
          </div>
          <p className="text-sm">From {formatAddresses(selected.from)}</p>
          <p className="text-sm">To {formatAddresses(selected.to)}</p>
          {content.isPending && <p role="status">Loading message…</p>}
          {content.error && (
            <p role="alert" className="text-destructive">
              {errorMessage(content.error)}
            </p>
          )}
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
                {body?.isTruncated && <p role="status">Message body is truncated.</p>}
              </div>
            );
          })}
          {detail?.attachments?.map((part) => (
            <Button key={part.partId} variant="outline" onClick={() => void download(part)}>
              {part.name || 'Download attachment'} ({part.size} bytes)
            </Button>
          ))}
          {downloadError && (
            <p role="alert" className="text-destructive">
              {downloadError}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
