// SPDX-License-Identifier: AGPL-3.0-only

import { useOperationsAccess } from './access';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getDashboard } from './api';
import { count, time } from './model';
import { AccessDenied, CollectionNotice, Coverage, QueryState, Status } from './shared';
import { ActivityChart } from './dashboard/ActivityChart';
import {
  RANGES,
  bucketLabel,
  collectorState,
  dashboardWindow,
  failureLink,
  formatCapacity,
  historyLink,
  offsetLabel,
  type Range,
  type Zone,
} from './dashboard/model';

const PATH = '/Management/CustomComponent/';
const SELECT =
  'h-9 min-w-0 rounded-md border bg-background px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-ring';

export function DashboardPage() {
  const access = useOperationsAccess();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawRange = searchParams.get('range');
  const range: Range = RANGES.some((item) => item.id === rawRange) ? (rawRange as Range) : 'today';
  const rawZone = searchParams.get('timezone');
  const zone: Zone = rawZone === 'utc' || rawZone === 'shanghai' ? rawZone : 'local';
  const query = useQuery({
    queryKey: ['operations', access.identity, 'dashboard', range, zone],
    enabled: access.permitted,
    queryFn: ({ signal }) => getDashboard(signal, dashboardWindow(range, zone)),
    refetchInterval: 30_000,
  });
  if (!access.permitted) return <AccessDenied />;
  const data = query.data;
  const window = data?.window ?? dashboardWindow(range, zone);
  const updateSelection = (key: 'range' | 'timezone', value: string) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set(key, value);
        return next;
      },
      { replace: true },
    );
  };
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const freshness = data ? collectorState(data, query.dataUpdatedAt) : 'unavailable';
  const collectionStatus = query.error
    ? 'Refresh failed · showing previous data'
    : freshness === 'current'
      ? 'Collector current'
      : freshness === 'stale'
        ? 'Collector data is stale'
        : 'Collector status unavailable';
  const criticalWarnings = data?.collectionWarnings?.filter((warning) => !warning.includes('transactional'));
  const historyDates = {
    after: new Date(window.after * 1000).toISOString(),
    before: new Date(window.before * 1000).toISOString(),
  };
  const failureEventsLink = `${PATH}OperationsEvents?${new URLSearchParams({ ...historyDates, category: 'deliveryFailure' })}`;
  const otherEventsLink = `${PATH}OperationsEvents?${new URLSearchParams({ ...historyDates, category: 'nonDeliveryFailure' })}`;
  const summary = data
    ? [
        {
          label: 'Received',
          value: data.received,
          note: 'Accepted incoming messages',
          to: historyLink('inbound', { ...historyDates, mode: 'messages' }),
        },
        {
          label: 'Submitted',
          value: data.sent,
          note: 'Authenticated submissions',
          to: historyLink('outbound', { ...historyDates, mode: 'messages' }),
        },
        {
          label: 'Mail with failed attempts',
          value: data.failedMessages,
          note: `${count(data.failureEvents)} delivery failure events`,
          to: failureEventsLink,
        },
      ]
    : [];
  return (
    <div className="min-w-0 space-y-6 py-4">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">Mail activity and current operations.</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
          aria-label="Refresh dashboard"
        >
          <RefreshCw className={query.isFetching ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
          Refresh
        </Button>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Activity period">
          {RANGES.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={range === item.id ? 'secondary' : 'ghost'}
              aria-pressed={range === item.id}
              onClick={() => updateSelection('range', item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>
        <label className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          Timezone
          <select
            className={SELECT}
            aria-label="Dashboard timezone"
            value={zone}
            onChange={(event) => updateSelection('timezone', event.target.value)}
          >
            <option value="local">Local · {localZone}</option>
            <option value="shanghai">Asia/Shanghai</option>
            <option value="utc">UTC</option>
          </select>
        </label>
      </div>
      <QueryState loading={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {data && (
        <>
          <section
            aria-label="Current operations summary"
            className="flex flex-wrap items-center gap-x-5 gap-y-1 border-y py-2 text-xs xl:hidden"
          >
            <span className="text-muted-foreground">Live</span>
            <Link
              to="/Management/x:QueuedMessage"
              className={`inline-flex min-h-9 items-center gap-2 rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring ${data.pending > 0 ? 'text-warning' : 'text-foreground'}`}
            >
              Queue <span className="font-semibold tabular-nums">{count(data.pending)}</span>
            </Link>
            <Link
              to={`${PATH}OperationsAlerts`}
              className={`inline-flex min-h-9 items-center gap-2 rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring ${(data.unresolvedAlerts ?? 0) > 0 ? 'text-warning' : 'text-foreground'}`}
            >
              Unresolved alerts <span className="font-semibold tabular-nums">{count(data.unresolvedAlerts)}</span>
            </Link>
            <Link
              to={`${PATH}OperationsAlerts?status=active`}
              className="inline-flex min-h-7 items-center gap-1 text-muted-foreground underline-offset-4 hover:underline"
            >
              {count(data.alerts)} awaiting acknowledgement
            </Link>
            <span role="status" className="flex min-h-7 items-center gap-2">
              <span
                aria-hidden="true"
                className={`size-1.5 shrink-0 rounded-full ${query.error || freshness !== 'current' ? 'bg-warning' : 'bg-success'}`}
              />
              {collectionStatus}
            </span>
          </section>
          <CollectionNotice truncated={data.truncated} warnings={criticalWarnings} />
          <div className="grid min-w-0 gap-8 xl:grid-cols-[minmax(0,1fr)_18rem] xl:gap-10">
            <div className="min-w-0 space-y-7">
              <section aria-labelledby="period-summary-title">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                  <h2 id="period-summary-title" className="section-title">
                    {RANGES.find((item) => item.id === range)?.label}
                  </h2>
                  <span className="text-xs text-muted-foreground">
                    {offsetLabel(window.timezoneOffset)} · {window.bucket === 'hour' ? 'Hourly' : 'Daily'} totals
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-x-5 gap-y-5 border-b pb-6 sm:grid-cols-3">
                  {summary.map((metric) => (
                    <div key={metric.label} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{metric.label}</dt>
                      <dd className="mt-1.5 font-display text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">
                        <Link
                          to={metric.to}
                          className="group inline-flex items-start gap-1 rounded-sm transition-colors hover:text-brand-text focus-visible:outline-2 focus-visible:outline-ring"
                          aria-label={`${metric.label}: ${count(metric.value)}. View history`}
                        >
                          {count(metric.value)}
                          <ArrowUpRight
                            className="mt-1 size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                            aria-hidden="true"
                          />
                        </Link>
                      </dd>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{metric.note}</p>
                    </div>
                  ))}
                </dl>
              </section>
              <section aria-labelledby="activity-title" className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h2 id="activity-title" className="section-title">
                    Mail activity
                  </h2>
                  <span className="text-xs text-muted-foreground">
                    {bucketLabel(window.after, window.timezoneOffset, 'day')} –{' '}
                    {bucketLabel(window.before, window.timezoneOffset, 'day')}
                  </span>
                </div>
                <ActivityChart series={data.series} window={window} />
              </section>
              <section aria-labelledby="failures-title" className="border-t pt-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 id="failures-title" className="section-title">
                    Recent delivery failures
                  </h2>
                  <Link
                    to={failureEventsLink}
                    className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    Delivery history →
                  </Link>
                </div>
                {data.recentFailures.length ? (
                  <ul className="divide-y">
                    {data.recentFailures.map((entry) => (
                      <li key={entry.id}>
                        <Link
                          to={failureLink(entry)}
                          className="group flex min-w-0 items-start justify-between gap-4 rounded-md py-4 transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="truncate text-sm font-medium">{entry.subject || 'Delivery attempt'}</p>
                            <p className="break-all text-xs text-muted-foreground">
                              {entry.from || 'Sender unavailable'} → {entry.to?.join(', ') || 'Recipient unavailable'}
                            </p>
                            <p className="break-words text-xs text-muted-foreground">
                              {entry.details ||
                                'Open the timeline to inspect the transport response and retry history.'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {time(entry.createdAt)} ·{' '}
                              {entry.direction === 'inbound'
                                ? 'Inbound'
                                : entry.direction === 'outbound'
                                  ? 'Outbound'
                                  : 'Delivery'}{' '}
                              · <Status value={entry.status} />
                            </p>
                          </div>
                          <ArrowUpRight
                            aria-hidden="true"
                            className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none"
                          />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="border-y border-dashed py-6">
                    <p className="text-sm">No failed delivery attempts in this period.</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Authentication, security and protocol events are counted separately.
                    </p>
                  </div>
                )}
              </section>
            </div>
            <aside
              aria-label="Current operations"
              className="min-w-0 space-y-6 border-t pt-6 xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0"
            >
              <section aria-labelledby="current-title">
                <div className="flex items-center justify-between gap-2">
                  <h2 id="current-title" className="section-title">
                    Current operations
                  </h2>
                  <span className="text-xs text-muted-foreground">Live</span>
                </div>
                <dl className="mt-4 divide-y">
                  <LiveMetric
                    label="Queued messages"
                    value={data.pending}
                    to="/Management/x:QueuedMessage"
                    warning={data.pending > 0}
                  />
                  <LiveMetric
                    label="Unresolved alerts"
                    value={data.unresolvedAlerts}
                    to={`${PATH}OperationsAlerts`}
                    warning={(data.unresolvedAlerts ?? 0) > 0}
                  />
                  <LiveMetric label="Archived copies" value={data.archived} to={`${PATH}MailArchive`} />
                </dl>
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                  Current queue and unresolved alerts. Archive count covers retained copies, independent of the selected
                  period.
                </p>
                <Link
                  to={`${PATH}OperationsAlerts?status=active`}
                  className="mt-2 inline-block py-1 text-xs text-brand-text hover:underline"
                >
                  {count(data.alerts)} awaiting acknowledgement
                </Link>
              </section>
              <section className="border-t pt-5" aria-labelledby="collection-title">
                <h2 id="collection-title" className="text-sm font-medium">
                  Collection
                </h2>
                <div className="mt-3 flex items-center gap-2 text-sm">
                  <span
                    aria-hidden="true"
                    className={`size-2 rounded-full ${query.error || freshness !== 'current' ? 'bg-warning' : 'bg-success'}`}
                  />
                  <span>{collectionStatus}</span>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Last heartbeat: {time(data.collector?.updatedAt)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Updated {new Date(query.dataUpdatedAt).toLocaleTimeString()} · every 30 seconds
                </p>
                <Link
                  to={`${PATH}DomainHealth`}
                  className="mt-3 inline-block py-1 text-xs text-brand-text underline-offset-4 hover:underline"
                >
                  Domain health →
                </Link>
              </section>
              <section className="border-t pt-5" aria-labelledby="resources-title">
                <h2 id="resources-title" className="text-sm font-medium">
                  Server resources
                </h2>
                <dl className="mt-3 space-y-3 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Server memory</dt>
                    <dd className="tabular-nums">{formatCapacity(data.serverMemory)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Available mail storage</dt>
                    <dd className="tabular-nums">{formatCapacity(data.diskAvailableBytes)}</dd>
                  </div>
                  {typeof data.diskUsedPercent === 'number' && (
                    <div>
                      <div className="mb-2 flex justify-between gap-3">
                        <dt className="text-muted-foreground">Mail filesystem used</dt>
                        <dd className="tabular-nums">{data.diskUsedPercent.toFixed(1)}%</dd>
                      </div>
                      <meter
                        className="block h-2 w-full accent-current"
                        min={0}
                        max={100}
                        value={data.diskUsedPercent}
                        aria-label="Mail filesystem used"
                      />
                      {typeof data.diskTotalBytes === 'number' && (
                        <p className="mt-1.5 text-muted-foreground">
                          {formatCapacity(data.diskUsedBytes)} of {formatCapacity(data.diskTotalBytes)}
                        </p>
                      )}
                      <p className="mt-1.5 text-muted-foreground">Includes other data on the same filesystem.</p>
                    </div>
                  )}
                </dl>
              </section>
              <section className="border-t pt-5" aria-labelledby="other-events-title">
                <h2 id="other-events-title" className="text-sm font-medium">
                  Non-delivery failures
                </h2>
                <p className="mt-2 font-display text-2xl font-semibold tabular-nums">
                  <Link
                    to={otherEventsLink}
                    aria-label={`${count(data.securityRejectedEvents)} non-delivery failure events. View events`}
                    className="transition-colors hover:text-brand-text"
                  >
                    {count(data.securityRejectedEvents)}
                  </Link>
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Failed or rejected events in this period, separate from queued delivery attempts.
                </p>
                <dl className="mt-3 divide-y text-xs">
                  {[
                    ['Inbound rejections', data.inboundRejectedEvents, 'inboundRejection'],
                    ['Security / authentication', data.securityFailureEvents, 'securityFailure'],
                    ['Storage errors', data.storageFailureEvents, 'storageFailure'],
                    ['Other failures', data.otherRejectedEvents, 'otherFailure'],
                  ].map(([label, value, category]) => (
                    <div key={String(category)} className="flex items-center justify-between gap-3 py-2">
                      <dt>
                        <Link
                          to={`${PATH}OperationsEvents?${new URLSearchParams({ ...historyDates, category: String(category) })}`}
                          className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                        >
                          {String(label)}
                        </Link>
                      </dt>
                      <dd className="font-medium tabular-nums">{count(value as number | undefined)}</dd>
                    </div>
                  ))}
                </dl>
                <Link
                  to={otherEventsLink}
                  className="mt-2 inline-block py-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Inspect events →
                </Link>
              </section>
            </aside>
          </div>
          <details className="border-t pt-3 text-xs text-muted-foreground">
            <summary className="w-fit cursor-pointer py-2 hover:text-foreground">
              Data coverage and metric definitions
            </summary>
            <div className="mt-3 max-w-4xl space-y-3 pb-3 leading-relaxed">
              <Coverage start={data.coverageStart} />
              <p>
                Received counts accepted incoming messages. Sent counts{' '}
                {data.sentUnit === 'authenticated submissions'
                  ? 'Authenticated submissions'
                  : 'submitted outgoing messages'}
                , not confirmed external mailbox delivery. Mail with failed attempts counts distinct queued messages
                with a failed or rejected delivery attempt; a later retry may succeed.
              </p>
              <p>
                The chart shows received messages, submitted messages and Recorded failure events. They are different
                units; no delivery success rate is calculated. Relay acceptance does not confirm final mailbox delivery.
              </p>
              <p>
                {window.bucket === 'day' && window.timezoneOffset === 0
                  ? 'Daily totals (UTC).'
                  : `Buckets use ${offsetLabel(window.timezoneOffset)} for this request.`}{' '}
                Local calendar dates and fixed offsets can differ around daylight-saving changes. Zero buckets mean no
                collected activity, not proof that the server was operating throughout.
              </p>
              <CollectionNotice
                warnings={data.collectionWarnings?.filter((warning) => warning.includes('transactional'))}
              />
              <p>
                Missing resource measurements are shown as unavailable. A current collector heartbeat is not a complete
                external availability check. Acknowledging an alert does not resolve its underlying condition.
              </p>
            </div>
          </details>
        </>
      )}
    </div>
  );
}

function LiveMetric({
  label,
  value,
  to,
  warning = false,
}: {
  label: string;
  value: number | undefined;
  to: string;
  warning?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <dt>
        <Link to={to} className="text-sm underline-offset-4 hover:underline">
          {label}
        </Link>
      </dt>
      <dd className={`text-xl font-semibold tabular-nums ${warning ? 'text-warning' : ''}`}>
        <Link to={to} aria-label={`${label}: ${count(value)}`}>
          {count(value)}
        </Link>
      </dd>
    </div>
  );
}
