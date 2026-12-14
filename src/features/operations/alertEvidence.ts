// SPDX-License-Identifier: AGPL-3.0-only

import type { OperationsRecord } from './api';

export interface AlertEvidence {
  at: number;
  value: number;
  threshold: number;
  windowMinutes: number;
  after: number;
  before: number;
  measurement: 'live' | 'events';
  triggered: boolean;
  truncated?: boolean;
  rule: {
    id: string;
    name: string;
    kind: string;
    enabled: boolean;
    threshold: number;
    windowMinutes: number;
    cooldownMinutes: number;
  };
}
export type AlertRecord = OperationsRecord & {
  trigger?: AlertEvidence;
  latestEvaluation?: AlertEvidence;
  resolutionReason?: string;
  resolution?: string;
};

const PATH = '/Management/CustomComponent/';
export function alertActivityLink(record: AlertRecord): string {
  const kind = record.trigger?.rule.kind ?? record.kind;
  if (kind === 'queueBacklog') return '/Management/x:QueuedMessage';
  if (kind === 'lowDiskSpace') return `${PATH}OperationsDashboard`;
  const category =
    kind === 'deliveryFailures'
      ? 'deliveryFailure'
      : kind === 'storageErrors'
        ? 'storageFailure'
        : kind === 'securityFailures'
          ? 'securityFailure'
          : '';
  const params = new URLSearchParams();
  if (category) params.set('category', category);
  if (record.trigger?.measurement === 'events') {
    params.set('after', String(record.trigger.after));
    params.set('before', String(record.trigger.before));
  }
  return `${PATH}OperationsEvents${params.size ? `?${params}` : ''}`;
}
