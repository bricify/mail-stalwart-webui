// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { AlertInsight } from './AlertInsight';
import { alertActivityLink, type AlertRecord } from './alertEvidence';

const record: AlertRecord = {
  id: 'incident',
  createdAt: 1000,
  kind: 'storageErrors',
  status: 'resolved',
  value: 0,
  threshold: 5,
  resolvedAt: 2000,
  trigger: {
    at: 1000,
    value: 7,
    threshold: 5,
    windowMinutes: 15,
    after: 100,
    before: 1001,
    measurement: 'events',
    triggered: true,
    rule: {
      id: 'storage-rule',
      name: 'Database errors',
      kind: 'storageErrors',
      enabled: true,
      threshold: 5,
      windowMinutes: 15,
      cooldownMinutes: 30,
    },
  },
  latestEvaluation: {
    at: 2000,
    value: 0,
    threshold: 5,
    windowMinutes: 15,
    after: 1100,
    before: 2001,
    measurement: 'events',
    triggered: false,
    rule: {
      id: 'storage-rule',
      name: 'Database errors',
      kind: 'storageErrors',
      enabled: true,
      threshold: 5,
      windowMinutes: 15,
      cooldownMinutes: 30,
    },
  },
  resolutionReason: 'conditionCleared',
};

describe('alert evidence and precise investigation', () => {
  it('uses the original trigger window and category after recovery rather than the latest observation window', () => {
    const url = new URL(alertActivityLink(record), 'https://example.test');
    expect(url.pathname).toContain('OperationsEvents');
    expect(url.searchParams.get('category')).toBe('storageFailure');
    expect(url.searchParams.get('after')).toBe('100');
    expect(url.searchParams.get('before')).toBe('1001');
    const output = renderToStaticMarkup(
      <MemoryRouter>
        <AlertInsight record={record} />
      </MemoryRouter>,
    );
    expect(output).toContain('Trigger value');
    expect(output).toContain('>7</dd>');
    expect(output).toContain('Latest evaluation');
    expect(output).toContain('Condition cleared');
    expect(output).toContain('Inspect trigger window');
  });
  it('does not invent original evidence or a precise window for legacy alerts', () => {
    const legacy = { ...record, trigger: undefined, latestEvaluation: undefined };
    const output = renderToStaticMarkup(
      <MemoryRouter>
        <AlertInsight record={legacy} />
      </MemoryRouter>,
    );
    expect(output).toContain('no retained trigger snapshot');
    expect(output).toContain('cannot be reconstructed');
    expect(output).not.toContain('Inspect trigger window');
    expect(alertActivityLink(legacy)).not.toContain('after=');
  });
  it('keeps queue and disk investigations on current measurements, and security on exact event taxonomy', () => {
    expect(alertActivityLink({ ...record, trigger: undefined, kind: 'queueBacklog' })).toBe(
      '/Management/x:QueuedMessage',
    );
    expect(alertActivityLink({ ...record, trigger: undefined, kind: 'lowDiskSpace' })).toContain('OperationsDashboard');
    expect(
      alertActivityLink({
        ...record,
        trigger: { ...record.trigger!, rule: { ...record.trigger!.rule, kind: 'securityFailures' } },
      }),
    ).toContain('category=securityFailure');
  });
  it('distinguishes rule removal from recovery of the underlying service', () => {
    const output = renderToStaticMarkup(
      <MemoryRouter>
        <AlertInsight record={{ ...record, resolutionReason: 'ruleRemoved' }} />
      </MemoryRouter>,
    );
    expect(output).toContain('Rule removed');
    expect(output).toContain('does not prove the underlying service recovered');
  });
});
