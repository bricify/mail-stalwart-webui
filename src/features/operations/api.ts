// SPDX-License-Identifier: AGPL-3.0-only

import { apiFetch, apiFetchJson } from '@/services/api';

export const OPERATIONS_READ = ['impersonate', 'sysAccountQuery'] as const;
export type Collection = 'inbound' | 'outbound' | 'archive' | 'audit' | 'alerts';
export interface OperationsRecord {
  id: string;
  createdAt: number;
  from?: string;
  to?: string[];
  subject?: string;
  queueId?: string;
  spanId?: string;
  direction?: 'inbound' | 'outbound' | 'system';
  status?: string;
  event?: string;
  details?: string;
  remoteIp?: string;
  sourceIp?: string;
  submissionSpanId?: string;
  durability?: string;
  acknowledgedAt?: number;
  resolvedAt?: number;
  lastEvaluatedAt?: number;
  size?: number;
  expiresAt?: number;
  blobHash?: string;
  actor?: number;
  action?: string;
  target?: string;
  outcome?: string;
  ruleId?: string;
  name?: string;
  kind?: string;
  value?: number;
  threshold?: number;
}
export interface OperationsFilters {
  text: string;
  from: string;
  to: string;
  after: string;
  before: string;
  status: string;
  direction: string;
}
export const EMPTY_FILTERS: OperationsFilters = {
  text: '',
  from: '',
  to: '',
  after: '',
  before: '',
  status: '',
  direction: '',
};
export interface PageResult {
  items: OperationsRecord[];
  total: number;
  page: number;
  limit: number;
  coverageStart: number | null;
  truncated?: boolean;
  collectionWarnings?: string[];
}
export interface Dashboard {
  coverageStart: number | null;
  received: number;
  sent: number;
  failed: number;
  pending: number;
  archived: number;
  alerts: number;
  serverMemory?: number | null;
  diskAvailableBytes?: number | null;
  collector?: { updatedAt?: number; status?: string } | null;
  series: { date: string; received: number; sent: number; failed: number }[];
  recentFailures: OperationsRecord[];
  truncated?: boolean;
  failedUnit?: string;
  sentUnit?: string;
  collectionWarnings?: string[];
}
export interface ArchiveDetail {
  record: OperationsRecord;
  subject: string;
  from: string;
  to: string;
  text: string;
  textTruncated?: boolean;
  parseError?: boolean;
  attachments: { name: string; contentType: string; size: number }[];
}
export type AlertKind = 'deliveryFailures' | 'queueBacklog' | 'storageErrors' | 'securityFailures' | 'lowDiskSpace';
export interface AlertRule {
  id: string;
  name: string;
  kind: AlertKind;
  threshold: number;
  windowMinutes: number;
  cooldownMinutes: number;
  enabled: boolean;
}
export interface OperationsConfig {
  historyDays: number;
  auditDays: number;
  archiveDays: number;
  archiveEnabled: boolean;
  alertRules: AlertRule[];
}
export interface OperationsBrand {
  displayName: string;
  logo: string | null;
  logoDark: string | null;
  icon: string | null;
  accentColor: string;
  accentColorDark: string;
  colorScheme: 'auto' | 'light' | 'dark';
  footerText: string;
  cookieNotice: string;
}
const BASE = '/api/operations';

/** Local calendar dates are converted to instants so the date controls match the operator's timezone. */
export function listQuery(filters: OperationsFilters, page: number, limit = 50): string {
  const params = new URLSearchParams({
    page: String(Math.max(0, Math.trunc(page))),
    limit: String(Math.min(100, Math.max(1, Math.trunc(limit)))),
  });
  for (const [key, raw] of Object.entries(filters)) {
    const value = raw.trim();
    if (!value) continue;
    if (key === 'after' || key === 'before') {
      const date = new Date(`${value}T00:00:00`);
      if (Number.isNaN(date.getTime())) throw new Error('Choose a valid date.');
      params.set(key, date.toISOString());
    } else params.set(key, value);
  }
  return params.toString();
}
export const getOperations = (collection: Collection, filters: OperationsFilters, page: number, signal?: AbortSignal) =>
  apiFetchJson<PageResult>(`${BASE}/${collection}?${listQuery(filters, page)}`, { signal });
export const getDashboard = (signal?: AbortSignal) => apiFetchJson<Dashboard>(`${BASE}/dashboard`, { signal });
export const getArchive = (id: string, signal?: AbortSignal) =>
  apiFetchJson<ArchiveDetail>(`${BASE}/archive/${encodeURIComponent(id)}`, { signal });
export const acknowledgeAlert = (id: string) =>
  apiFetchJson<{ ok: boolean }>(`${BASE}/alerts/${encodeURIComponent(id)}/ack`, { method: 'POST' });
export const getConfig = (signal?: AbortSignal) => apiFetchJson<OperationsConfig>(`${BASE}/config`, { signal });
export async function saveConfig(config: OperationsConfig): Promise<OperationsConfig> {
  await apiFetchJson<{ ok: boolean }>(`${BASE}/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  return getConfig();
}
export const getOperationsBrand = (signal?: AbortSignal) =>
  apiFetchJson<OperationsBrand>(`${BASE}/branding`, { signal });
export async function saveOperationsBrand(brand: OperationsBrand): Promise<OperationsBrand> {
  await apiFetchJson<{ ok: boolean }>(`${BASE}/branding`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(brand),
  });
  return getOperationsBrand();
}
export async function archiveDownload(id: string): Promise<Blob> {
  const response = await apiFetch(`${BASE}/archive/${encodeURIComponent(id)}/download`);
  return response.blob();
}
