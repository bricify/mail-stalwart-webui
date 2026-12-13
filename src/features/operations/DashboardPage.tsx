// SPDX-License-Identifier: AGPL-3.0-only

import { useOperationsAccess } from './access';

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { getDashboard, type Dashboard } from './api';
import { bytes, count, time } from './model';
import { AccessDenied, CollectionNotice, Coverage, QueryState, Status, WorkspaceHeader } from './shared';

export function DashboardPage() {
  const access = useOperationsAccess();
  const query = useQuery({
    queryKey: ['operations', access.identity, 'dashboard'],
    enabled: access.permitted,
    queryFn: ({ signal }) => getDashboard(signal),
    refetchInterval: 30_000,
  });
  if (!access.permitted) return <AccessDenied />;
  const data = query.data;
  return (
    <div className="space-y-6 py-4">
      <WorkspaceHeader
        title="Dashboard"
        description="Mail activity recorded by this server. Counts and delivery events cover the retained history."
      >
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          Refresh
        </Button>
      </WorkspaceHeader>
      <QueryState loading={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Coverage start={data.coverageStart} />
            <span className="text-xs text-muted-foreground">
              Updated {new Date(query.dataUpdatedAt).toLocaleTimeString()} · refreshes every 30 seconds
            </span>
          </div>
          <CollectionNotice truncated={data.truncated} warnings={data.collectionWarnings} />
          <dl className="grid grid-cols-2 gap-x-8 gap-y-6 border-b pb-6 sm:grid-cols-3 xl:grid-cols-6">
            {[
              ['Received', data.received, 'Accepted incoming messages'],
              [
                'Sent',
                data.sent,
                data.sentUnit === 'authenticated submissions'
                  ? 'Authenticated submissions'
                  : 'Submitted outgoing messages',
              ],
              ['Failures', data.failed, data.failedUnit === 'events' ? 'Recorded failure events' : 'Recorded failures'],
              ['Pending', data.pending, 'Messages currently queued'],
              ['Archived', data.archived, 'Retained independent copies'],
              ['Active alerts', data.alerts, 'Not yet acknowledged'],
            ].map(([label, value, description]) => (
              <div key={label}>
                <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                <dd className="mt-2 font-display text-3xl font-semibold tracking-tight tabular-nums">
                  {count(value as number)}
                </dd>
                <p className="mt-1 text-xs text-muted-foreground">{description}</p>
              </div>
            ))}
          </dl>
          <dl className="flex flex-wrap gap-x-8 gap-y-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Server memory</dt>
              <dd className="mt-1 font-medium">{bytes(data.serverMemory)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Available mail storage</dt>
              <dd className="mt-1 font-medium">{bytes(data.diskAvailableBytes)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Collector heartbeat</dt>
              <dd className="mt-1 font-medium">{time(data.collector?.updatedAt)}</dd>
            </div>
          </dl>
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="section-title">Mail activity</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Daily totals (UTC) from retained events. Relay acceptance does not confirm final mailbox delivery.
                </p>
              </div>
              <div className="flex gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <i className="block h-0.5 w-4 bg-primary" />
                  Received
                </span>
                <span className="flex items-center gap-1.5">
                  <i className="block h-0.5 w-4 bg-foreground" />
                  Sent
                </span>
                <span className="flex items-center gap-1.5">
                  <i className="block h-0.5 w-4 bg-destructive" />
                  Failures
                </span>
              </div>
            </div>
            {data.series.length ? (
              <>
                <ActivityChart series={data.series} />
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">View chart data</summary>
                  <div className="mt-3 max-h-52 overflow-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr>
                          {['Date', 'Received', 'Sent', 'Failures'].map((name) => (
                            <th className="p-2 font-medium" key={name}>
                              {name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.series.map((entry) => (
                          <tr key={entry.date}>
                            <td className="p-2">{entry.date}</td>
                            <td className="p-2">{count(entry.received)}</td>
                            <td className="p-2">{count(entry.sent)}</td>
                            <td className="p-2">{count(entry.failed)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            ) : (
              <p className="py-16 text-center text-sm text-muted-foreground">No activity has been recorded yet.</p>
            )}
          </section>
          <section className="space-y-3 border-t pt-6">
            <div className="flex items-center justify-between">
              <h2 className="section-title">Recent failures</h2>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/Management/CustomComponent/OutboundHistory">Delivery history</Link>
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    {['Time', 'Message / sender', 'Recipient', 'Result', 'Details'].map((name) => (
                      <th className="px-3 py-3 font-medium first:pl-0" key={name}>
                        {name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.recentFailures.map((entry) => (
                    <tr key={entry.id} className="border-b align-top">
                      <td className="whitespace-nowrap py-3 pr-3 text-xs text-muted-foreground">
                        {time(entry.createdAt)}
                      </td>
                      <td className="min-w-44 px-3 py-3">
                        <div>{entry.subject || entry.from || '—'}</div>
                        <p className="mt-1 break-all text-xs text-muted-foreground">{entry.from}</p>
                      </td>
                      <td className="max-w-xs break-all px-3 py-3 text-xs">{entry.to?.join(', ') || '—'}</td>
                      <td className="px-3 py-3">
                        <Status value={entry.status} />
                      </td>
                      <td className="max-w-sm break-words px-3 py-3 text-xs text-muted-foreground">
                        {entry.details || entry.event}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.recentFailures.length && (
                <p className="py-8 text-center text-sm text-muted-foreground">No failures in retained history.</p>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function ActivityChart({ series }: { series: Dashboard['series'] }) {
  const ceiling = Math.max(
    4,
    Math.ceil(Math.max(...series.flatMap((day) => [day.received, day.sent, day.failed])) / 4) * 4,
  );
  const x = (index: number) => (series.length === 1 ? 510 : 50 + (index * 920) / (series.length - 1));
  const y = (value: number) => 245 - (value * 220) / ceiling;
  const ticks = [
    ...new Set([0, Math.floor((series.length - 1) / 3), Math.floor(((series.length - 1) * 2) / 3), series.length - 1]),
  ];
  return (
    <div className="overflow-x-auto">
      <svg
        className="h-64 w-full min-w-[440px]"
        viewBox="0 0 1000 280"
        preserveAspectRatio="none"
        role="img"
        aria-label="Daily received and sent message counts and failure event counts. Exact values are available in the chart data table."
      >
        {[0, 1, 2, 3, 4].map((tick) => (
          <g key={tick}>
            <line x1={50} y1={y((ceiling * tick) / 4)} x2={970} y2={y((ceiling * tick) / 4)} stroke="var(--border)" />
            <text x={40} y={y((ceiling * tick) / 4) + 4} textAnchor="end" fill="var(--muted-foreground)" fontSize={11}>
              {count((ceiling * tick) / 4)}
            </text>
          </g>
        ))}
        {ticks.map((index) => (
          <text
            key={index}
            x={x(index)}
            y={269}
            textAnchor={index === 0 ? 'start' : index === series.length - 1 ? 'end' : 'middle'}
            fill="var(--muted-foreground)"
            fontSize={11}
          >
            {series[index].date}
          </text>
        ))}
        {(['received', 'sent', 'failed'] as const).map((key) => (
          <g key={key}>
            <polyline
              points={series.map((entry, index) => `${x(index)},${y(entry[key])}`).join(' ')}
              fill="none"
              stroke={
                key === 'received' ? 'var(--primary)' : key === 'sent' ? 'var(--foreground)' : 'var(--destructive)'
              }
              strokeWidth={2}
              strokeDasharray={key === 'failed' ? '5 4' : undefined}
              vectorEffect="non-scaling-stroke"
            />
            {series.length === 1 && (
              <circle
                cx={x(0)}
                cy={y(series[0][key])}
                r={3}
                fill={
                  key === 'received' ? 'var(--primary)' : key === 'sent' ? 'var(--foreground)' : 'var(--destructive)'
                }
              />
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}
