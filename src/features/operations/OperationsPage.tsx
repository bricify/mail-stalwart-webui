// SPDX-License-Identifier: AGPL-3.0-only

import { useOperationsAccess } from './access';
import { AlertInsight } from './AlertInsight';

import { useEffect, useMemo, useRef, useState } from 'react';
import { HighlightedText } from './HighlightedText';
import { archiveNeighbour } from './archiveNavigation';
import {
  archiveAttachmentDownload,
  archiveAttachmentFilename,
  auditActionLabel,
  auditTargetLink,
} from './archiveTools';
import { HistoryWorkspace } from './HistoryWorkspace';
import { operationPage, readOperationsFilters, updateOperationsQuery } from './historyQuery';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { PageProps } from '@/extensions/types';
import { errorMessage } from '@/lib/jmapErrors';
import {
  acknowledgeAlert,
  archiveDownload,
  EMPTY_FILTERS,
  getArchive,
  getConfig,
  getOperations,
  type Collection,
  type OperationsFilters,
  type OperationsRecord,
} from './api';
import {
  ALERT_KINDS,
  ALERT_STATUSES,
  HISTORY_STATUSES,
  STATUS_LABELS,
  bytes,
  count,
  downloadBlob,
  time,
} from './model';
import { AccessDenied, CollectionNotice, Coverage, QueryState, Status, WorkspaceHeader } from './shared';

const PAGES: Record<string, { collection: Collection; title: string; description: string }> = {
  InboundHistory: {
    collection: 'inbound',
    title: 'Inbound history',
    description: 'Receive events, rejections and local delivery results. One message can have several events.',
  },
  OutboundHistory: {
    collection: 'outbound',
    title: 'Outbound history',
    description:
      'Delivery attempts and SMTP responses. A relay accepting a message does not confirm delivery to the final mailbox.',
  },
  MailArchive: {
    collection: 'archive',
    title: 'Archive',
    description: 'Independent copies of accepted messages, retained separately from live mailboxes.',
  },
  OperationsAudit: {
    collection: 'audit',
    title: 'Audit',
    description: 'Administrator actions and access to archived messages.',
  },
  OperationsAlerts: {
    collection: 'alerts',
    title: 'Alerts',
    description: 'In-app alerts from configured rules. Acknowledgement does not resolve the underlying condition.',
  },
};
const SELECT = 'h-10 rounded-md border bg-background px-3 text-sm';
function MailSummary({ record, query = '' }: { record: OperationsRecord; query?: string }) {
  return (
    <>
      <div className="font-medium">
        <HighlightedText text={record.subject || record.event || '(No subject)'} query={query} />
      </div>
      <div className="mt-1 break-all text-xs text-muted-foreground">
        {record.from || '—'} → {record.to?.join(', ') || '—'}
      </div>
    </>
  );
}
export function RecordDetails({
  record,
  collection,
  onRelated,
  highlightQuery = '',
}: {
  record: OperationsRecord;
  collection: Collection;
  onRelated: (id: string) => void;
  highlightQuery?: string;
}) {
  const access = useOperationsAccess();
  const archive = useQuery({
    queryKey: ['operations', access.identity, 'archive-detail', record.id],
    enabled: access.permitted && collection === 'archive',
    staleTime: 30_000,
    queryFn: ({ signal }) => getArchive(record.id, signal),
  });
  const [exporting, setExporting] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [exportingPart, setExportingPart] = useState<string | null>(null);
  const targetLink = collection === 'audit' ? auditTargetLink(record) : null;
  async function downloadAttachment(partId: string, name: string) {
    setExporting(true);
    setExportingPart(partId);
    setDownloadError('');
    try {
      downloadBlob(await archiveAttachmentDownload(record.id, partId), archiveAttachmentFilename(name));
    } catch (error) {
      setDownloadError(errorMessage(error));
    } finally {
      setExporting(false);
      setExportingPart(null);
    }
  }
  async function download() {
    setExporting(true);
    setDownloadError('');
    try {
      downloadBlob(await archiveDownload(record.id), `archive-${record.id}.eml`);
    } catch (error) {
      setDownloadError(errorMessage(error));
    } finally {
      setExporting(false);
    }
  }
  const fields =
    collection === 'audit'
      ? [
          [
            'Actor',
            record.actorName || record.actorEmail || (record.actor === undefined ? '—' : `Account ${record.actor}`),
          ],
          ['Action', auditActionLabel(record.action)],
          ['Raw action', record.action],
          ['Target', record.target],
          ['Outcome', record.outcome],
          ['Client IP', record.remoteIp],
        ]
      : collection === 'alerts'
        ? [
            ['Condition', record.kind && (ALERT_KINDS[record.kind as keyof typeof ALERT_KINDS] ?? record.kind)],
            ['Latest observed value', record.kind === 'lowDiskSpace' ? bytes(record.value) : count(record.value)],
            ['Threshold', record.kind === 'lowDiskSpace' ? bytes(record.threshold) : count(record.threshold)],
            ['Rule', record.ruleId],
            ['Last checked', time(record.lastEvaluatedAt)],
            ['Acknowledged', time(record.acknowledgedAt)],
            ['Resolved', time(record.resolvedAt)],
          ]
        : [
            ['From', record.from],
            ['To', record.to?.join(', ')],
            ['Direction', record.direction],
            ['Source IP', record.sourceIp || (record.status === 'accepted' ? record.remoteIp : undefined)],
            ['Remote endpoint IP', record.remoteIp],
            ['Recording', record.durability],
            ['Event', record.event],
            ['Queue ID', record.queueId],
            ['Session ID', record.spanId],
            ['Submission session', record.submissionSpanId],
            ...(collection === 'archive'
              ? [
                  ['Size', bytes(record.size)],
                  ['Retained until', time(record.expiresAt)],
                  ['Content hash', record.blobHash],
                ]
              : []),
          ];
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-[minmax(5rem,8rem)_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Time</dt>
        <dd>{time(record.createdAt)}</dd>
        <dt className="text-muted-foreground">Status</dt>
        <dd>
          <Status value={record.status ?? record.outcome} />
        </dd>
        {fields.map(([name, value]) => (
          <div className="contents" key={name}>
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="break-all">{value || '—'}</dd>
          </div>
        ))}
      </dl>
      {targetLink && (
        <Button variant="outline" size="sm" asChild>
          <Link to={targetLink.href}>{targetLink.label}</Link>
        </Button>
      )}
      {(record.queueId || record.spanId) && ['inbound', 'outbound'].includes(collection) && (
        <Button variant="outline" size="sm" onClick={() => onRelated(record.queueId || record.spanId!)}>
          Show related events
        </Button>
      )}
      {collection === 'archive' && record.queueId && (
        <Button variant="outline" size="sm" asChild>
          <Link
            to={`/Management/CustomComponent/${record.direction === 'inbound' ? 'InboundHistory' : 'OutboundHistory'}?queueId=${encodeURIComponent(record.queueId)}&selected=${encodeURIComponent(record.queueId)}`}
          >
            View delivery events
          </Link>
        </Button>
      )}
      {collection === 'alerts' && <AlertInsight record={record} />}
      {record.details && (
        <section>
          <h3 className="mb-2 text-sm font-medium">Details</h3>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-muted p-3 font-mono text-xs">
            {record.details}
          </pre>
        </section>
      )}
      {collection === 'archive' && (
        <>
          <QueryState loading={archive.isPending} error={archive.error} retry={() => void archive.refetch()} />
          {archive.data && (
            <section className="space-y-3 border-t pt-4">
              <h3 className="font-medium">
                <HighlightedText
                  text={archive.data.subject || record.subject || '(No subject)'}
                  query={highlightQuery}
                />
              </h3>
              <p className="break-all text-xs text-muted-foreground">
                {archive.data.from} → {archive.data.to}
              </p>
              {!!archive.data.cc?.length && (
                <p className="break-all text-xs text-muted-foreground">
                  Cc: {Array.isArray(archive.data.cc) ? archive.data.cc.join(', ') : archive.data.cc}
                </p>
              )}
              {archive.data.messageId && (
                <p className="break-all font-mono text-xs">Message-ID: {archive.data.messageId}</p>
              )}
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words font-sans text-sm">
                {archive.data.text ? (
                  <HighlightedText text={archive.data.text} query={highlightQuery} />
                ) : (
                  'No plain-text preview available. Download the original message to inspect its contents.'
                )}
              </pre>
              {archive.data.parseError && (
                <p role="status" className="text-sm text-muted-foreground">
                  The message preview could not be parsed. The original message is available for download.
                </p>
              )}
              {archive.data.textTruncated && (
                <p role="status" className="text-xs text-muted-foreground">
                  Preview truncated. Download the original EML for the complete message.
                </p>
              )}
              {!!archive.data.attachments.length && (
                <div className="space-y-2 border-t pt-3">
                  <h4 className="text-sm font-medium">Attachments</h4>
                  {archive.data.attachments.map((attachment, index) => (
                    <div key={`${attachment.name}-${index}`} className="flex justify-between gap-3 text-sm">
                      <span className="break-all">{attachment.name || 'Unnamed attachment'}</span>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="text-muted-foreground">{bytes(attachment.size)}</span>
                        {attachment.partId && attachment.downloadable !== false ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={exporting}
                            onClick={() => void downloadAttachment(attachment.partId!, attachment.name)}
                          >
                            {exportingPart === attachment.partId ? 'Downloading…' : 'Download attachment'}
                          </Button>
                        ) : (
                          <span className="max-w-40 text-xs text-muted-foreground">
                            {attachment.downloadable === false
                              ? 'Exceeds single-attachment download limit; use original EML'
                              : 'Available in original EML'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {!!archive.data.authenticationResults?.length && (
                <section className="rounded-lg bg-muted p-3">
                  <h4 className="text-sm font-medium">Authentication declarations in archived copy</h4>
                  {archive.data.authenticationResults.map((result, index) => (
                    <pre key={index} className="mt-2 whitespace-pre-wrap break-all text-xs">
                      {result}
                    </pre>
                  ))}
                </section>
              )}
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  Stored headers & authentication declarations
                </summary>
                <p className="mt-2 text-xs text-muted-foreground">
                  These headers are from the archived copy, not a fresh independent check. Outbound archives may precede
                  relay modifications.
                </p>
                <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">
                  {archive.data.headers?.map((header) => `${header.name}: ${header.value}`).join('\n') ||
                    'No stored headers available.'}
                </pre>
              </details>
              <p className="text-xs text-muted-foreground">
                The original EML includes all message parts and attachments. Opening and downloading archive entries are
                audited.
              </p>
              <Button variant="outline" onClick={() => void download()} disabled={exporting}>
                {exporting ? 'Downloading…' : 'Download original EML'}
              </Button>
            </section>
          )}
          {downloadError && (
            <p role="alert" className="text-sm text-destructive">
              {downloadError}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function OperationsPage({ viewName }: PageProps) {
  const component = viewName.split('/').at(-1) ?? '';
  const pageInfo = PAGES[component];
  if (component === 'OperationsEvents') return <HistoryWorkspace direction="events" title="Event history" />;
  if (pageInfo?.collection === 'inbound' || pageInfo?.collection === 'outbound')
    return <HistoryWorkspace direction={pageInfo.collection} title={pageInfo.title} />;
  return pageInfo ? (
    <OperationsList key={pageInfo.collection} {...pageInfo} />
  ) : (
    <p role="alert">Unknown operations page.</p>
  );
}
function OperationsList({
  collection,
  title,
  description,
}: {
  collection: Collection;
  title: string;
  description: string;
}) {
  const access = useOperationsAccess();
  const client = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigationEpoch = useRef(0);
  const navigationSearch = useRef(searchParams.toString());
  useEffect(() => {
    navigationSearch.current = searchParams.toString();
    return () => {
      navigationEpoch.current++;
    };
  }, [searchParams]);
  const [pendingNavigation, setPendingNavigation] = useState<{ epoch: number; source: string } | null>(null);
  const navigationPending = pendingNavigation?.source === searchParams.toString();
  const [navigationError, setNavigationError] = useState('');
  function cancelNavigation() {
    navigationEpoch.current += 1;
    setPendingNavigation(null);
    setNavigationError('');
  }
  const serialized = JSON.stringify(readOperationsFilters(searchParams));
  const filters = useMemo(() => JSON.parse(serialized) as OperationsFilters, [serialized]);
  const [draftState, setDraftState] = useState({ key: serialized, value: filters });
  const draft = draftState.key === serialized ? draftState.value : filters;
  const setDraft = (value: OperationsFilters) => setDraftState({ key: serialized, value });
  const setFilters = (value: OperationsFilters) => {
    cancelNavigation();
    setSearchParams(updateOperationsQuery(searchParams, { ...value, page: null, selected: null }));
  };
  const page = operationPage(searchParams);
  const setPage = (value: number) => {
    cancelNavigation();
    setSearchParams(updateOperationsQuery(searchParams, { page: value ? String(value + 1) : null, selected: null }));
  };
  const selectedId = searchParams.get('selected');
  const setSelected = (record: OperationsRecord | null) => {
    cancelNavigation();
    setSearchParams(updateOperationsQuery(searchParams, { selected: record?.id ?? null }));
  };
  const [filterError, setFilterError] = useState('');
  const query = useQuery({
    queryKey: ['operations', access.identity, collection, filters, page],
    enabled: access.permitted,
    queryFn: ({ signal }) => getOperations(collection, filters, page, signal),
    refetchInterval: selectedId ? false : 30_000,
  });
  const capture = useQuery({
    queryKey: ['operations', access.identity, 'config'],
    enabled: access.permitted && collection === 'archive',
    queryFn: ({ signal }) => getConfig(signal),
    staleTime: 30_000,
  });
  const ack = useMutation({
    mutationFn: acknowledgeAlert,
    onSuccess: () => void client.invalidateQueries({ queryKey: ['operations', access.identity] }),
  });
  const mail = ['inbound', 'outbound', 'archive'].includes(collection);
  const statusOptions =
    collection === 'alerts'
      ? ALERT_STATUSES
      : collection === 'archive'
        ? []
        : collection === 'audit'
          ? []
          : HISTORY_STATUSES;
  const rows = query.data?.items ?? [];
  const selectedArchive = useQuery({
    queryKey: ['operations', access.identity, 'archive-detail', selectedId],
    enabled: access.permitted && collection === 'archive' && !!selectedId,
    staleTime: 30_000,
    queryFn: ({ signal }) => getArchive(selectedId!, signal),
  });
  const selected = rows.find((record) => record.id === selectedId) ?? selectedArchive.data?.record ?? null;
  const previousArchive = archiveNeighbour(rows, selectedId, page, query.data?.total ?? 0, query.data?.limit ?? 50, -1);
  const nextArchive = archiveNeighbour(rows, selectedId, page, query.data?.total ?? 0, query.data?.limit ?? 50, 1);
  async function navigateArchive(delta: -1 | 1) {
    const neighbour = delta === -1 ? previousArchive : nextArchive;
    if (!neighbour || navigationPending) return;
    if (neighbour.kind === 'record') {
      setSelected(neighbour.record);
      return;
    }
    const epoch = ++navigationEpoch.current;
    const sourceSearch = searchParams.toString();
    setPendingNavigation({ epoch, source: sourceSearch });
    setNavigationError('');
    try {
      const result = await client.fetchQuery({
        queryKey: ['operations', access.identity, collection, filters, neighbour.page],
        queryFn: ({ signal }) => getOperations(collection, filters, neighbour.page, signal),
      });
      if (epoch !== navigationEpoch.current || navigationSearch.current !== sourceSearch) return;
      const record = neighbour.edge === 'first' ? result.items[0] : result.items.at(-1);
      if (!record) {
        setNavigationError(
          'No neighbouring messages remain in these results. Close the message and refresh the archive.',
        );
        return;
      }
      setSearchParams(
        updateOperationsQuery(searchParams, {
          page: neighbour.page ? String(neighbour.page + 1) : null,
          selected: record.id,
        }),
      );
    } catch (failure) {
      if (epoch === navigationEpoch.current && navigationSearch.current === sourceSearch)
        setNavigationError(errorMessage(failure));
    } finally {
      setPendingNavigation((current) => (current?.epoch === epoch ? null : current));
    }
  }
  if (!access.permitted) return <AccessDenied />;
  return (
    <div className="space-y-5 py-4">
      <WorkspaceHeader title={title} description={description}>
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          Refresh
        </Button>
        {collection === 'alerts' && (
          <Button variant="outline" asChild>
            <Link to="/Settings/CustomComponent/OperationsAlertRules">Rules</Link>
          </Button>
        )}
        {collection === 'archive' && (
          <Button variant="outline" asChild>
            <Link to="/Settings/CustomComponent/OperationsRetention">Retention</Link>
          </Button>
        )}
      </WorkspaceHeader>
      {collection === 'archive' && capture.data && (
        <p
          role="status"
          className={
            capture.data.archiveEnabled
              ? 'text-sm text-muted-foreground'
              : 'rounded-xl bg-destructive-soft p-4 text-sm text-destructive'
          }
        >
          {capture.data.archiveEnabled
            ? 'New accepted messages are being archived. Existing copies keep their recorded expiry.'
            : 'Capture is disabled. New messages are not being archived; existing copies remain available until their recorded expiry.'}
        </p>
      )}
      {collection === 'archive' && <QueryState error={capture.error} retry={() => void capture.refetch()} />}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (
            draft.after &&
            draft.before &&
            new Date(/^\d+$/.test(draft.after) ? Number(draft.after) * 1000 : draft.after).getTime() >=
              new Date(/^\d+$/.test(draft.before) ? Number(draft.before) * 1000 : draft.before).getTime()
          ) {
            setFilterError('Before date must be later than the from date.');
            return;
          }
          setFilterError('');
          setFilters({ ...draft });
        }}
      >
        <label className="space-y-1 text-xs text-muted-foreground">
          Search
          <Input
            className="w-56 text-foreground"
            value={draft.text}
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            placeholder={
              collection === 'audit'
                ? 'Action, actor or target'
                : collection === 'archive'
                  ? 'Address, subject or body'
                  : 'Address, subject or details'
            }
          />
        </label>
        {mail &&
          (['from', 'to'] as const).map((key) => (
            <label className="space-y-1 text-xs text-muted-foreground" key={key}>
              {key === 'from' ? 'Sender' : 'Recipient'}
              <Input
                className="w-48 text-foreground"
                value={draft[key]}
                onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
              />
            </label>
          ))}
        {(['after', 'before'] as const).map((key) => (
          <label className="space-y-1 text-xs text-muted-foreground" key={key}>
            {key === 'after' ? 'From date' : 'Before date (exclusive)'}
            <Input
              className="text-foreground"
              type="text"
              placeholder="Local date or exact timestamp"
              value={draft[key]}
              onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
            />
          </label>
        ))}
        {!!statusOptions.length && (
          <label className="space-y-1 text-xs text-muted-foreground">
            Status
            <select
              className={`${SELECT} block text-foreground`}
              value={draft.status}
              onChange={(event) => setDraft({ ...draft, status: event.target.value })}
            >
              <option value="">All statuses</option>
              {statusOptions.map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status] ?? status}
                </option>
              ))}
            </select>
          </label>
        )}
        {collection === 'archive' && (
          <label className="space-y-1 text-xs text-muted-foreground">
            Direction
            <select
              className={`${SELECT} block text-foreground`}
              value={draft.direction}
              onChange={(event) => setDraft({ ...draft, direction: event.target.value })}
            >
              <option value="">All directions</option>
              <option value="inbound">Inbound</option>
              <option value="outbound">Outbound</option>
              <option value="system">System</option>
            </select>
          </label>
        )}
        <Button type="submit">Search</Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setDraft({ ...EMPTY_FILTERS });
            setFilters({ ...EMPTY_FILTERS });
            setFilterError('');
          }}
        >
          Clear
        </Button>
      </form>
      {filterError && (
        <p role="alert" className="text-sm text-destructive">
          {filterError}
        </p>
      )}
      <Coverage start={query.data?.coverageStart} />
      <CollectionNotice truncated={query.data?.truncated} warnings={query.data?.collectionWarnings} />
      <QueryState loading={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {ack.error && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(ack.error)}
        </p>
      )}
      {query.data && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  {[
                    'Time',
                    mail ? 'Message' : collection === 'audit' ? 'Action' : 'Alert',
                    mail ? 'Result' : collection === 'audit' ? 'Actor / target' : 'Condition',
                    'Details',
                    '',
                  ].map((label, index) => (
                    <th className="px-3 py-3 font-medium first:pl-0" key={`${label}-${index}`}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((record) => (
                  <tr key={record.id} className="border-b align-top transition-colors hover:bg-muted/40">
                    <td className="whitespace-nowrap px-3 py-4 pl-0 text-xs text-muted-foreground">
                      {time(record.createdAt)}
                    </td>
                    <td className="min-w-52 max-w-md px-3 py-4">
                      {mail ? (
                        <MailSummary record={record} query={collection === 'archive' ? filters.text : ''} />
                      ) : collection === 'audit' ? (
                        <>
                          <div className="font-medium">{auditActionLabel(record.action)}</div>
                          <div className="mt-1 break-all font-mono text-xs text-muted-foreground">
                            {record.action || '—'}
                          </div>
                          <Status value={record.outcome} />
                        </>
                      ) : (
                        <>
                          <div className="font-medium">{record.name}</div>
                          <Status value={record.status} />
                        </>
                      )}
                    </td>
                    <td className="max-w-xs break-words px-3 py-4">
                      {mail ? (
                        <>
                          <Status value={record.status} />
                          <div className="mt-1 text-xs text-muted-foreground">
                            {record.event ||
                              (collection === 'archive' ? `${bytes(record.size)} · ${record.direction ?? ''}` : '')}
                          </div>
                        </>
                      ) : collection === 'audit' ? (
                        <>
                          <div>{record.actorName || record.actorEmail || `Account ${record.actor ?? '—'}`}</div>
                          <div className="mt-1 break-all text-xs text-muted-foreground">
                            {auditTargetLink(record) ? (
                              <Link to={auditTargetLink(record)!.href} className="text-brand-text hover:underline">
                                {record.target}
                              </Link>
                            ) : (
                              record.target || '—'
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <div>{ALERT_KINDS[record.kind as keyof typeof ALERT_KINDS] ?? record.kind}</div>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {record.kind === 'lowDiskSpace' ? bytes(record.value) : count(record.value)} / threshold{' '}
                            {record.kind === 'lowDiskSpace' ? bytes(record.threshold) : count(record.threshold)}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="max-w-sm break-words px-3 py-4 text-xs text-muted-foreground">
                      <p className="line-clamp-3">{record.details || '—'}</p>
                      {record.remoteIp && <p className="mt-1 font-mono">{record.remoteIp}</p>}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setSelected(record)}>
                          View
                        </Button>
                        {collection === 'alerts' && record.status === 'active' && access.canConfigure && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={ack.isPending}
                            onClick={() => ack.mutate(record.id)}
                          >
                            Acknowledge
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p className="py-12 text-center text-sm text-muted-foreground">
                No {collection === 'archive' ? 'archived messages' : collection === 'alerts' ? 'alerts' : 'events'}{' '}
                match these filters.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              {count(query.data.total)}{' '}
              {collection === 'archive' ? 'messages' : collection === 'alerts' ? 'alerts' : 'events'}
            </span>
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                disabled={!page || query.isFetching}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <span>Page {page + 1}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={(page + 1) * query.data.limit >= query.data.total || query.isFetching}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
      <Dialog
        open={!!selectedId}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {collection === 'archive'
                ? 'Archived message'
                : collection === 'audit'
                  ? 'Audit event'
                  : collection === 'alerts'
                    ? 'Alert details'
                    : 'Delivery event'}
            </DialogTitle>
            <DialogDescription>{selected?.id ?? ''}</DialogDescription>
          </DialogHeader>
          {collection === 'archive' && (
            <QueryState
              loading={selectedArchive.isPending}
              error={selectedArchive.error}
              retry={() => void selectedArchive.refetch()}
            />
          )}
          {selected && collection === 'archive' && (
            <div className="space-y-2">
              <div className="flex justify-between gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!previousArchive || navigationPending}
                  onClick={() => void navigateArchive(-1)}
                >
                  Previous message
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!nextArchive || navigationPending}
                  onClick={() => void navigateArchive(1)}
                >
                  Next message
                </Button>
              </div>
              {navigationPending && (
                <p role="status" className="text-xs text-muted-foreground">
                  Loading neighbouring results…
                </p>
              )}
              {navigationError && (
                <p role="alert" className="text-sm text-destructive">
                  {navigationError}
                </p>
              )}
              {rows.every((row) => row.id !== selected.id) && (
                <p className="text-xs text-muted-foreground">
                  This linked message is outside the current filtered result page. Close it to choose another result.
                </p>
              )}
            </div>
          )}
          {selected && (
            <RecordDetails
              key={selected.id}
              record={selected}
              collection={collection}
              highlightQuery={filters.text}
              onRelated={(id) => {
                const related = { ...EMPTY_FILTERS, text: id };
                setDraft(related);
                setFilters(related);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
