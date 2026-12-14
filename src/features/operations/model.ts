// SPDX-License-Identifier: AGPL-3.0-only

import type { AlertKind, AlertRule, OperationsBrand, OperationsConfig } from './api';

export const ALERT_KINDS: Record<AlertKind, string> = {
  deliveryFailures: 'Delivery failures',
  queueBacklog: 'Queue backlog',
  storageErrors: 'Storage errors',
  securityFailures: 'Security failures',
  lowDiskSpace: 'Low disk space',
};
export const HISTORY_STATUSES = ['accepted', 'transportAccepted', 'deferred', 'rejected', 'failed', 'info'] as const;
export const ALERT_STATUSES = ['active', 'acknowledged', 'resolved'] as const;
export const STATUS_LABELS: Record<string, string> = {
  accepted: 'Accepted',
  transportAccepted: 'Transport accepted',
  deferred: 'Deferred',
  rejected: 'Rejected',
  failed: 'Failed',
  info: 'Event',
  archived: 'Archived',
  active: 'Active',
  acknowledged: 'Acknowledged',
  resolved: 'Resolved',
  partial: 'Mixed recipient outcomes',
  unknown: 'Unknown',
};
export const time = (value: number | null | undefined) => (value ? new Date(value * 1000).toLocaleString() : '—');
export const count = (value: number | null | undefined) => (typeof value === 'number' ? value.toLocaleString() : '—');
export function bytes(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit ? value.toFixed(1) : value} ${units[unit]}`;
}
export function ruleSummary(rule: AlertRule): string {
  const limit =
    rule.kind === 'lowDiskSpace' ? `free space below ${bytes(rule.threshold)}` : `threshold ${count(rule.threshold)}`;
  const window = ['queueBacklog', 'lowDiskSpace'].includes(rule.kind)
    ? 'current state'
    : `${rule.windowMinutes}-minute window`;
  return `${rule.enabled ? 'enabled' : 'disabled'} · ${ALERT_KINDS[rule.kind]} · ${limit} · ${window} · ${rule.cooldownMinutes}-minute cooldown`;
}
export function ruleChanges(before: AlertRule[], after: AlertRule[]): string[] {
  const previous = new Map(before.map((rule) => [rule.id, rule]));
  const changes: string[] = [];
  for (const rule of after) {
    const old = previous.get(rule.id);
    if (!old) changes.push(`Add ${rule.name}: ${ruleSummary(rule)}`);
    else if (JSON.stringify(old) !== JSON.stringify(rule))
      changes.push(`${old.name}: ${ruleSummary(old)} → ${rule.name}: ${ruleSummary(rule)}`);
    previous.delete(rule.id);
  }
  for (const rule of previous.values()) changes.push(`Remove ${rule.name}: ${ruleSummary(rule)}`);
  return changes;
}
export function validateConfig(config: OperationsConfig): string | null {
  for (const key of ['historyDays', 'auditDays', 'archiveDays'] as const) {
    if (!Number.isInteger(config[key]) || config[key] < 1 || config[key] > 36500)
      return 'Retention must be a whole number from 1 to 36,500 days.';
  }
  if (config.alertRules.length > 64) return 'At most 64 alert rules are supported.';
  const ids = new Set<string>();
  for (const rule of config.alertRules) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(rule.id) || ids.has(rule.id)) return 'Alert rules need unique identifiers.';
    ids.add(rule.id);
    if (!rule.name.trim() || new TextEncoder().encode(rule.name).length > 128)
      return 'Give every alert rule a name of up to 128 bytes.';
    if (!Object.hasOwn(ALERT_KINDS, rule.kind)) return 'Choose a supported alert condition.';
    if (!Number.isSafeInteger(rule.threshold) || rule.threshold < 1)
      return 'Thresholds must be positive whole numbers within the supported range.';
    for (const key of ['windowMinutes', 'cooldownMinutes'] as const) {
      if (!Number.isInteger(rule[key]) || rule[key] < 1 || rule[key] > 10080)
        return 'Alert windows and cooldowns must be whole numbers from 1 to 10,080 minutes.';
    }
  }
  return null;
}
const HEX = /^#[0-9a-f]{6}$/i;
const DATA_IMAGE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
export const MAX_BRAND_IMAGE_BYTES = 256 * 1024;
export function validBrandImage(value: string): boolean {
  const match = DATA_IMAGE.exec(value);
  if (!match || match[2].length % 4 !== 0) return false;
  try {
    const data = atob(match[2]);
    if (!data.length || data.length > MAX_BRAND_IMAGE_BYTES) return false;
    if (match[1] === 'png') return data.startsWith('\x89PNG\r\n\x1a\n');
    if (match[1] === 'jpeg') return data.startsWith('\xff\xd8\xff');
    return data.startsWith('RIFF') && data.slice(8, 12) === 'WEBP';
  } catch {
    return false;
  }
}
export function validateBrand(brand: OperationsBrand): string | null {
  if (
    !brand.displayName.trim() ||
    [...brand.displayName].length > 64 ||
    [...brand.displayName].some((char) => {
      const code = char.codePointAt(0)!;
      return code < 32 || (code >= 127 && code <= 159);
    })
  )
    return 'Enter a brand name of 1–64 characters.';
  if (!HEX.test(brand.accentColor) || !HEX.test(brand.accentColorDark))
    return 'Use six-digit hex colours, such as #2563eb.';
  if (!['auto', 'light', 'dark'].includes(brand.colorScheme)) return 'Choose a supported colour scheme.';
  if (
    new TextEncoder().encode(brand.footerText).length > 4096 ||
    new TextEncoder().encode(brand.cookieNotice).length > 4096
  )
    return 'Footer and cookie notices must each be at most 4,096 bytes.';
  for (const key of ['logo', 'logoDark', 'icon'] as const) {
    if (brand[key] !== null && !validBrandImage(brand[key]))
      return 'Images must be PNG, JPEG or WebP, up to 256 KB each.';
  }
  return null;
}
export async function readBrandImage(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > MAX_BRAND_IMAGE_BYTES)
    throw new Error('Choose a PNG, JPEG or WebP image up to 256 KB.');
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The image could not be read.'));
    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('The image could not be read.'));
    reader.readAsDataURL(file);
  });
  if (!validBrandImage(data)) throw new Error('The image does not match its declared format.');
  return data;
}
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.replace(/[^\w.-]/g, '_');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
