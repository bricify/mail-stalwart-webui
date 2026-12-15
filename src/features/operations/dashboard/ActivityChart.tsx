// SPDX-License-Identifier: AGPL-3.0-only

import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Dashboard } from '../api';
import { count } from '../model';
import { bucketLabel, type DashboardWindow } from './model';

const SERIES = [
  { key: 'received', label: 'Received', color: 'var(--chart-1)' },
  { key: 'sent', label: 'Submitted', color: 'var(--chart-4)' },
  { key: 'failed', label: 'Failure events', color: 'var(--destructive)' },
] as const;
type SeriesKey = (typeof SERIES)[number]['key'];

export function ActivityChart({ series, window }: { series: Dashboard['series']; window: DashboardWindow }) {
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({ received: true, sent: true, failed: true });
  const points = series.map((point) => ({
    ...point,
    timestamp: point.timestamp ?? Math.floor(new Date(`${point.date}T00:00:00Z`).getTime() / 1000),
  }));
  const hasActivity = points.some((point) => point.received || point.sent || point.failed);
  return (
    <div className="min-w-0">
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Visible chart series">
        {SERIES.map(({ key, label, color }) => (
          <button
            type="button"
            key={key}
            aria-pressed={visible[key]}
            onClick={() => setVisible((current) => ({ ...current, [key]: !current[key] }))}
            className="flex min-h-9 items-center gap-2 rounded-md px-2 text-xs transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span
              aria-hidden="true"
              className={`block w-4 border-t-2 ${key === 'failed' ? 'border-dashed' : ''}`}
              style={{ borderColor: color, opacity: visible[key] ? 1 : 0.25 }}
            />
            <span className={visible[key] ? 'text-foreground' : 'text-muted-foreground line-through'}>{label}</span>
          </button>
        ))}
      </div>
      {!hasActivity || points.length < 2 ? (
        <div className="flex min-h-36 flex-col justify-center border-y border-dashed py-6">
          <p className="text-sm font-medium">
            {hasActivity ? 'The first activity is recorded' : 'No activity in this period'}
          </p>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            {hasActivity
              ? 'Choose a longer period as more history becomes available. Exact counts are listed below.'
              : 'Accepted mail and failed delivery attempts will appear here. Earlier, uncollected activity is not included.'}
          </p>
          {hasActivity && (
            <div className="mt-4 flex flex-wrap gap-5 text-sm tabular-nums">
              {SERIES.map(({ key, label }) => (
                <span key={key}>
                  {label}: {count(points[0][key])}
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="h-56 min-w-0 sm:h-64" aria-label="Mail activity trend">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 640, height: 256 }}>
            <LineChart data={points} accessibilityLayer margin={{ top: 8, right: 12, bottom: 4, left: -20 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 5" />
              <XAxis
                dataKey="timestamp"
                axisLine={false}
                tickLine={false}
                minTickGap={36}
                tickMargin={12}
                tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                tickFormatter={(value: number) => bucketLabel(value, window.timezoneOffset, window.bucket)}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
                domain={[0, (maximum: number) => Math.max(1, maximum)]}
                tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                tickFormatter={(value: number) => (value >= 1000 ? `${Math.round(value / 1000)}k` : String(value))}
              />
              <Tooltip
                contentStyle={{
                  background: 'var(--popover)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  color: 'var(--foreground)',
                  fontSize: 12,
                }}
                labelStyle={{ color: 'var(--muted-foreground)', marginBottom: 8 }}
                labelFormatter={(value) => bucketLabel(Number(value), window.timezoneOffset, window.bucket, true)}
                formatter={(value, name) => [count(Number(value)), name]}
                cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
              />
              {SERIES.map(({ key, label, color }) => (
                <Line
                  key={key}
                  dataKey={key}
                  name={label}
                  stroke={color}
                  strokeWidth={2}
                  type="linear"
                  dot={points.length <= 2 ? { r: 3 } : false}
                  activeDot={{ r: 4, stroke: 'var(--background)', strokeWidth: 2 }}
                  strokeDasharray={key === 'failed' ? '5 4' : undefined}
                  hide={!visible[key]}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {!Object.values(visible).some(Boolean) && (
        <p role="status" className="text-xs text-muted-foreground">
          All series are hidden. Select a series to show it.
        </p>
      )}
      <details className="mt-4 text-xs text-muted-foreground">
        <summary className="w-fit cursor-pointer py-2 hover:text-foreground">View chart data</summary>
        <div className="mt-2 max-h-52 overflow-auto">
          <table className="w-full text-left tabular-nums">
            <caption className="sr-only">Mail counts and failure event counts by time bucket</caption>
            <thead>
              <tr>
                {['Time', 'Received', 'Submitted', 'Failure events'].map((label) => (
                  <th key={label} scope="col" className="p-2 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((entry) => (
                <tr key={entry.timestamp} className="border-t">
                  <td className="p-2">{bucketLabel(entry.timestamp, window.timezoneOffset, window.bucket, true)}</td>
                  <td className="p-2">{count(entry.received)}</td>
                  <td className="p-2">{count(entry.sent)}</td>
                  <td className="p-2">{count(entry.failed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
