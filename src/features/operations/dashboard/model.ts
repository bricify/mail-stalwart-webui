// SPDX-License-Identifier: AGPL-3.0-only

import type { Dashboard, OperationsRecord } from '../api';
export type { DashboardWindow } from '../api';
import type { DashboardWindow } from '../api';

export const RANGES = [
  { id: 'today', label: 'Today' },
  { id: '24h', label: '24 hours' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
] as const;
export type Range = (typeof RANGES)[number]['id'];
export type Zone = 'local' | 'shanghai' | 'utc';
export type DashboardData = Dashboard;

export function zoneOffset(zone: Zone, now = new Date()): number {
  return zone === 'utc' ? 0 : zone === 'shanghai' ? 480 : -now.getTimezoneOffset();
}
export function offsetLabel(offset: number): string {
  const absolute = Math.abs(offset);
  return `UTC${offset < 0 ? '−' : '+'}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
}
export function dashboardWindow(range: Range, zone: Zone, now = new Date()): DashboardWindow {
  const before = Math.floor(now.getTime() / 1000);
  const timezoneOffset = zoneOffset(zone, now);
  const day = 86400;
  const localMidnight = Math.floor((before + timezoneOffset * 60) / day) * day - timezoneOffset * 60;
  return {
    after: range === 'today' ? localMidnight : before - (range === '24h' ? day : range === '7d' ? day * 7 : day * 30),
    before,
    timezoneOffset,
    bucket: range === 'today' || range === '24h' ? 'hour' : 'day',
  };
}
export function formatCapacity(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const unit = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log(Math.max(1, value)) / Math.log(1024))));
  return `${(value / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`;
}
export function bucketLabel(timestamp: number, offset: number, bucket: 'hour' | 'day', detailed = false): string {
  const shifted = new Date((timestamp + offset * 60) * 1000);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    month: bucket === 'day' || detailed ? 'short' : undefined,
    day: bucket === 'day' || detailed ? 'numeric' : undefined,
    hour: bucket === 'hour' ? '2-digit' : undefined,
    minute: bucket === 'hour' ? '2-digit' : undefined,
    hour12: false,
  }).format(shifted);
}
export function historyLink(direction: OperationsRecord['direction'], params: Record<string, string> = {}): string {
  const page = direction === 'inbound' ? 'InboundHistory' : 'OutboundHistory';
  const query = new URLSearchParams(params).toString();
  return `/Management/CustomComponent/${page}${query ? `?${query}` : ''}`;
}
export function failureLink(record: OperationsRecord): string {
  return historyLink(
    record.direction,
    record.queueId
      ? { selected: record.queueId, queueId: record.queueId, mode: 'messages' }
      : { text: record.spanId || record.id, mode: 'events' },
  );
}
export function collectorState(
  data: DashboardData,
  updatedAt: number,
  now = Date.now(),
): 'current' | 'stale' | 'unavailable' {
  if (!data.collector?.updatedAt) return 'unavailable';
  if (now - updatedAt > 90_000 || now / 1000 - data.collector.updatedAt > 180 || data.collector.status === 'error')
    return 'stale';
  return 'current';
}
