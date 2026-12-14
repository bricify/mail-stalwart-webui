// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from 'vitest';
import {
  bucketLabel,
  collectorState,
  dashboardWindow,
  failureLink,
  formatCapacity,
  offsetLabel,
  type DashboardData,
} from './model';

describe('dashboard time windows', () => {
  it('starts today at midnight in the selected offset, with an exclusive current bound', () => {
    const now = new Date('2026-12-13T19:30:00Z');
    const shanghai = dashboardWindow('today', 'shanghai', now);
    const utc = dashboardWindow('today', 'utc', now);
    expect(shanghai).toEqual({
      after: Date.parse('2026-12-13T16:00:00Z') / 1000,
      before: now.getTime() / 1000,
      timezoneOffset: 480,
      bucket: 'hour',
    });
    expect(utc.after).toBe(Date.parse('2026-12-13T00:00:00Z') / 1000);
  });
  it('keeps 24 hours and 7/30 days as rolling durations rather than calendar approximations', () => {
    for (const [range, days, bucket] of [
      ['24h', 1, 'hour'],
      ['7d', 7, 'day'],
      ['30d', 30, 'day'],
    ] as const) {
      const window = dashboardWindow(range, 'shanghai', new Date('2026-12-14T03:12:34Z'));
      expect(window.before - window.after).toBe(days * 86400);
      expect(window.bucket).toBe(bucket);
    }
  });
  it('recomputes the upper bound on the next refresh', () => {
    const first = dashboardWindow('24h', 'utc', new Date('2026-12-14T03:00:00Z'));
    const next = dashboardWindow('24h', 'utc', new Date('2026-12-14T03:00:30Z'));
    expect(next.before - first.before).toBe(30);
    expect(next.after - first.after).toBe(30);
  });
  it('formats chart buckets in the selected timezone instead of the browser timezone', () => {
    const timestamp = Date.parse('2026-12-13T19:30:00Z') / 1000;
    expect(bucketLabel(timestamp, 480, 'hour')).toBe('03:30');
    expect(bucketLabel(timestamp, 0, 'hour')).toBe('19:30');
    expect(offsetLabel(-330)).toBe('UTC−05:30');
    expect(offsetLabel(480)).toBe('UTC+08:00');
  });
});

describe('dashboard operational semantics', () => {
  it('opens the exact queue trace in the correct delivery direction, including encoded ids', () => {
    const url = failureLink({ id: 'event', createdAt: 0, direction: 'inbound', queueId: '12/34+56' });
    expect(url).toContain('/InboundHistory?');
    const params = new URLSearchParams(url.split('?')[1]);
    expect(params.get('selected')).toBe('12/34+56');
    expect(params.get('queueId')).toBe('12/34+56');
    expect(params.get('mode')).toBe('messages');
  });
  it('does not treat stale dashboard data or missing collector readings as current', () => {
    const data = { collector: { updatedAt: 1000, status: 'ok' } } as DashboardData;
    expect(collectorState(data, 1_030_000, 1_040_000)).toBe('current');
    expect(collectorState(data, 1_030_000, 1_200_000)).toBe('stale');
    expect(collectorState({ ...data, collector: null }, 1_030_000, 1_040_000)).toBe('unavailable');
    expect(collectorState({ ...data, collector: { updatedAt: 1030, status: 'error' } }, 1_030_000, 1_040_000)).toBe(
      'stale',
    );
  });
  it('renders missing measurements as unavailable and scales actual capacity into GiB/TiB', () => {
    expect(formatCapacity(null)).toBe('—');
    expect(formatCapacity(undefined)).toBe('—');
    expect(formatCapacity(0)).toBe('0 B');
    expect(formatCapacity(36 * 1024 ** 3)).toBe('36 GiB');
    expect(formatCapacity(2 * 1024 ** 4)).toBe('2 TiB');
  });
});
