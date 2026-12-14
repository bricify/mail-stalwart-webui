// SPDX-License-Identifier: AGPL-3.0-only
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  getMessages,
  getMessageTrace,
  getOperations,
  type MessageSummary,
  type MessagePage,
  type PageResult,
  type OperationsFilters,
  type OperationsRecord,
} from './api';
import { useOperationsAccess } from './access';
import { count, STATUS_LABELS, time } from './model';
import { AccessDenied, CollectionNotice, Coverage, QueryState, Status, WorkspaceHeader } from './shared';
import { operationPage, readOperationsFilters, updateOperationsQuery } from './historyQuery';

const SELECT = 'h-10 rounded-md border bg-background px-3 text-sm text-foreground';
const SUMMARY_STATUSES = ['accepted', 'transportAccepted', 'deferred', 'failed', 'rejected', 'partial', 'unknown'];
const EVENT_CATEGORIES: Record<string, string> = {
  deliveryFailure: 'Delivery failure events',
  nonDeliveryFailure: 'Other failed or rejected events',
  inboundRejection: 'Inbound message rejections',
  securityFailure: 'Security and authentication failures',
  storageFailure: 'Storage failures',
  otherFailure: 'Other operational failures',
};
function RecipientRoute({ recipient }: { recipient: MessageSummary['recipients'][number] }) {
  return (
    <span className="block text-xs text-muted-foreground">
      {recipient.role === 'to'
        ? 'To'
        : recipient.role === 'cc'
          ? 'Cc'
          : recipient.role === 'envelope'
            ? 'Envelope recipient'
            : 'Header role not retained'}
      {' · '}
      {recipient.route === 'local'
        ? 'Local transport'
        : recipient.route === 'remote'
          ? 'Remote transport'
          : 'Route not retained'}
      {recipient.routeHost && <span className="block break-all font-mono">{recipient.routeHost}</span>}
    </span>
  );
}
function eventExplanation(record: OperationsRecord) {
  const explanations: Record<string, string> = {
    'security.ip-blocked': 'Connection blocked by the server IP policy.',
    'auth.failed': 'Authentication failed; this does not mean a business email failed delivery.',
    'smtp.relay-not-allowed': 'The SMTP client was not allowed to relay to that recipient.',
    'delivery.dsn-perm-fail': 'A permanent recipient failure was reported.',
    'delivery.dsn-temp-fail': 'The recipient was deferred and may be retried.',
    'delivery.dsn-success': 'Recipient transport acceptance was recorded.',
    'delivery.delivered': 'The transport accepted this recipient; a remote inbox receipt is separate evidence.',
    'queue.rescheduled': 'Internal queue bookkeeping; this does not change the recipient delivery result.',
  };
  return (
    explanations[record.event ?? ''] ??
    (record.event?.startsWith('store.')
      ? 'A storage operation reported this result. Inspect the retained details.'
      : record.event?.startsWith('smtp.') && ['failed', 'rejected'].includes(record.status ?? '')
        ? 'The SMTP request was rejected. Inspect the retained protocol reason.'
        : null)
  );
}
function historyInstant(value: string) {
  return /^\d+$/.test(value)
    ? Number(value) * 1000
    : new Date(value.includes('T') ? value : `${value}T00:00:00`).getTime();
}
export function MessageTimeline({ queueId }: { queueId: string }) {
  const access = useOperationsAccess();
  const trace = useQuery({
    queryKey: ['operations', access.identity, 'message-trace', queueId],
    enabled: access.permitted,
    queryFn: ({ signal }) => getMessageTrace(queueId, signal),
  });
  return (
    <div className="space-y-4">
      <QueryState loading={trace.isPending} error={trace.error} retry={() => void trace.refetch()} />
      {trace.data && (
        <>
          <p className="break-words text-sm font-medium">{trace.data.message.subject || '(No subject)'}</p>
          <p className="break-all text-xs text-muted-foreground">
            {trace.data.message.from} → {trace.data.message.to.join(', ')}
          </p>
          <div className="space-y-1 break-all text-xs text-muted-foreground">
            <div>Submission span: {trace.data.message.spanId || 'Not retained'}</div>
            <div>Message-ID: {trace.data.message.messageId || 'Not indexed in this legacy history'}</div>
          </div>
          <p className="text-xs text-muted-foreground">
            Recipient states come from retained explicit outcomes. Relay acceptance is not final mailbox delivery;
            missing evidence remains unknown.
          </p>
          <CollectionNotice truncated={trace.data.truncated} warnings={trace.data.collectionWarnings} />
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="p-3">Recipient</th>
                  <th>Latest recorded state</th>
                  <th className="p-3">Time</th>
                </tr>
              </thead>
              <tbody>
                {trace.data.recipients.map((recipient) => (
                  <tr key={recipient.address} className="border-b last:border-0">
                    <td className="break-all p-3">
                      {recipient.address}
                      <RecipientRoute recipient={recipient} />
                    </td>
                    <td>
                      <Status value={recipient.status} />
                    </td>
                    <td className="p-3 text-xs">{time(recipient.lastEventAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {trace.data.archiveId && (
            <Button size="sm" variant="outline" asChild>
              <Link to={`/Management/CustomComponent/MailArchive?selected=${encodeURIComponent(trace.data.archiveId)}`}>
                Open archived message
              </Link>
            </Button>
          )}
          <h3 className="text-sm font-medium">Recorded timeline · {trace.data.events.length} events</h3>
          <ol className="space-y-3 border-l border-border pl-4">
            {trace.data.events.map((record) => (
              <li key={record.id} className="space-y-1 rounded-lg bg-muted/30 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <Status value={record.status} />
                  <span className="text-muted-foreground">{time(record.createdAt)}</span>
                </div>
                <p className="break-all text-sm">{record.event}</p>
                {eventExplanation(record) && (
                  <p className="text-xs text-muted-foreground">{eventExplanation(record)}</p>
                )}
                {!!record.to?.length && (
                  <p className="break-all text-xs text-muted-foreground">{record.to.join(', ')}</p>
                )}
                {record.details && <pre className="whitespace-pre-wrap break-words text-xs">{record.details}</pre>}
                {record.remoteIp && <p className="font-mono text-xs text-muted-foreground">{record.remoteIp}</p>}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
export function HistoryWorkspace({
  direction,
  title,
}: {
  direction: 'inbound' | 'outbound' | 'events';
  title: string;
}) {
  const access = useOperationsAccess();
  const [params, setParams] = useSearchParams();
  const serialized = JSON.stringify(readOperationsFilters(params));
  const filters = useMemo(
    () => ({ ...JSON.parse(serialized), ...(direction === 'events' ? {} : { direction }) }) as OperationsFilters,
    [serialized, direction],
  );
  const [draftState, setDraft] = useState({ key: serialized, value: filters });
  const draft = draftState.key === serialized ? draftState.value : filters;
  const [validation, setValidation] = useState('');
  const mode = direction === 'events' || params.get('mode') === 'events' ? 'events' : 'messages';
  const selected = params.get('selected') ?? '';
  const page = operationPage(params);
  const query = useQuery<MessagePage | PageResult>({
    queryKey: ['operations', access.identity, direction, mode, filters, page],
    enabled: access.permitted,
    queryFn: ({ signal }) =>
      mode === 'messages' ? getMessages(filters, page, signal) : getOperations(direction, filters, page, signal),
    refetchInterval: selected ? false : 30_000,
  });
  function change(changes: Record<string, string | null>) {
    setParams(updateOperationsQuery(params, changes));
  }
  if (!access.permitted) return <AccessDenied />;
  const summaries = mode === 'messages' ? (query.data?.items as MessageSummary[] | undefined) : undefined;
  const events = mode === 'events' ? (query.data?.items as OperationsRecord[] | undefined) : undefined;
  const statuses =
    mode === 'messages'
      ? SUMMARY_STATUSES
      : ['accepted', 'transportAccepted', 'deferred', 'rejected', 'failed', 'info'];
  return (
    <div className="space-y-5 py-4">
      <WorkspaceHeader
        title={title}
        description="Follow each message and recipient through acceptance, retries and transport. Relay acceptance does not confirm delivery to the final mailbox."
      >
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          Refresh
        </Button>
      </WorkspaceHeader>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={direction === 'events'}
            variant={mode === 'messages' ? 'secondary' : 'ghost'}
            aria-pressed={mode === 'messages'}
            onClick={() => change({ mode: null, page: null, status: null, selected: null })}
          >
            Messages
          </Button>
          <Button
            size="sm"
            variant={mode === 'events' ? 'secondary' : 'ghost'}
            aria-pressed={mode === 'events'}
            onClick={() => change({ mode: 'events', page: null, status: null, selected: null })}
          >
            Technical events
          </Button>
        </div>
        <span className="text-xs text-muted-foreground">Filters and open timeline are preserved in this URL.</span>
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.after && draft.before && historyInstant(draft.after) >= historyInstant(draft.before)) {
            setValidation('Before date must be later than from date.');
            return;
          }
          setValidation('');
          change({ ...draft, page: null, selected: null });
        }}
      >
        {(['text', 'from', 'to', 'after', 'before', 'queueId', 'spanId', 'messageId'] as const).map((key) => (
          <label key={key} className="space-y-1 text-xs text-muted-foreground">
            {
              {
                text: 'Search',
                from: 'Sender',
                to: 'Recipient',
                after: 'From date',
                before: 'Before date (exclusive)',
                queueId: 'Exact queue ID',
                spanId: 'Exact span ID',
                messageId: 'Exact Message-ID',
              }[key]
            }
            <Input
              className="w-44 text-foreground"
              type="text"
              placeholder={key === 'after' || key === 'before' ? 'Local date or exact timestamp' : undefined}
              value={draft[key] ?? ''}
              onChange={(event) => setDraft({ key: serialized, value: { ...draft, [key]: event.target.value } })}
            />
          </label>
        ))}
        <label className="space-y-1 text-xs text-muted-foreground">
          Status
          <select
            className={`${SELECT} block`}
            value={draft.status}
            onChange={(event) => setDraft({ key: serialized, value: { ...draft, status: event.target.value } })}
          >
            <option value="">All statuses</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status] ?? status}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit">Search</Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setValidation('');
            setDraft({
              key: JSON.stringify(readOperationsFilters(new URLSearchParams())),
              value: {
                ...readOperationsFilters(new URLSearchParams()),
                direction: direction === 'events' ? '' : direction,
              },
            });
            setParams(mode === 'events' ? { mode } : {});
          }}
        >
          Clear
        </Button>
      </form>
      {validation && (
        <p role="alert" className="text-sm text-destructive">
          {validation}
        </p>
      )}
      {filters.category && (
        <p className="text-xs text-muted-foreground">
          Event category: {EVENT_CATEGORIES[filters.category] ?? 'Unknown category'} · all directions in this view.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Dates use your local timezone; ISO timestamps and Unix seconds preserve exact bounds. Before is exclusive.
      </p>
      {mode === 'messages' && (
        <p className="text-xs text-muted-foreground">
          One row per queued message. Retries are events, not new messages. Pre-queue rejections and events without a
          queue ID are available under Technical events. Message-ID and header roles are indexed for new acceptances
          after this update; missing legacy metadata is not inferred.
        </p>
      )}
      <Coverage start={query.data?.coverageStart} />
      <CollectionNotice truncated={query.data?.truncated} warnings={query.data?.collectionWarnings} />
      <QueryState loading={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && (
        <>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b bg-muted/30 text-xs text-muted-foreground">
                  {[
                    'Time',
                    'Message / recipients',
                    mode === 'messages' ? 'Latest recorded state' : 'Event / state',
                    mode === 'messages' ? 'Events' : 'Details',
                    '',
                  ].map((label, index) => (
                    <th key={index} className="p-3 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summaries?.map((message) => (
                  <tr key={message.queueId} className="border-b align-top last:border-0 hover:bg-muted/30">
                    <td className="whitespace-nowrap p-3 text-xs text-muted-foreground">{time(message.createdAt)}</td>
                    <td className="min-w-56 max-w-md p-3">
                      <button
                        className="text-left font-medium hover:underline"
                        onClick={() => change({ selected: message.queueId })}
                      >
                        {message.subject || '(No subject)'}
                      </button>
                      <p className="mt-1 break-all text-xs text-muted-foreground">
                        {message.from} → {message.to.join(', ')}
                      </p>
                      <p className="mt-2 font-mono text-xs text-muted-foreground">Queue {message.queueId}</p>
                    </td>
                    <td className="p-3">
                      <Status value={message.status} />
                      {message.recipients.map((recipient) => (
                        <div key={recipient.address} className="mt-2 break-all text-xs">
                          <span className="text-muted-foreground">{recipient.address} · </span>
                          <Status value={recipient.status} />
                          <RecipientRoute recipient={recipient} />
                        </div>
                      ))}
                    </td>
                    <td className="p-3">{count(message.eventCount)}</td>
                    <td className="p-3">
                      <Button size="sm" variant="ghost" onClick={() => change({ selected: message.queueId })}>
                        Timeline
                      </Button>
                    </td>
                  </tr>
                ))}
                {events?.map((record) => (
                  <tr key={record.id} className="border-b align-top last:border-0">
                    <td className="whitespace-nowrap p-3 text-xs text-muted-foreground">{time(record.createdAt)}</td>
                    <td className="max-w-md break-all p-3">
                      <p className="font-medium">{record.subject || record.event}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {record.from || '—'} → {record.to?.join(', ') || '—'}
                      </p>
                    </td>
                    <td className="p-3">
                      <Status value={record.status} />
                      <p className="mt-1 text-xs">{record.event}</p>
                    </td>
                    <td className="max-w-md p-3">
                      {eventExplanation(record) && <p className="mb-1 text-xs">{eventExplanation(record)}</p>}
                      <pre className="whitespace-pre-wrap break-words text-xs">{record.details || '—'}</pre>
                    </td>
                    <td className="p-3">
                      {record.queueId && (
                        <Button size="sm" variant="ghost" onClick={() => change({ selected: record.queueId! })}>
                          Timeline
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!query.data.items.length && (
              <p className="py-12 text-center text-sm text-muted-foreground">No {mode} match these filters.</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              {count(query.data.total)} {mode}
            </span>
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                variant="outline"
                disabled={!page || query.isFetching}
                onClick={() => change({ page: String(page) })}
              >
                Previous
              </Button>
              <span>Page {page + 1}</span>
              <Button
                size="sm"
                variant="outline"
                disabled={(page + 1) * query.data.limit >= query.data.total || query.isFetching}
                onClick={() => change({ page: String(page + 2) })}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) change({ selected: null });
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Message timeline</DialogTitle>
            <DialogDescription>Queue {selected}</DialogDescription>
          </DialogHeader>
          {selected && <MessageTimeline queueId={selected} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
