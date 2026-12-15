// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from 'vitest';
import type { OperationsBrand, OperationsConfig } from './api';
import {
  ALERT_STATUSES,
  HISTORY_STATUSES,
  STATUS_LABELS,
  count,
  bytes,
  ruleChanges,
  MAX_BRAND_IMAGE_BYTES,
  time,
  validateBrand,
  validateConfig,
  validBrandImage,
} from './model';
const brand: OperationsBrand = {
  displayName: 'Bricify Mail',
  logo: null,
  logoDark: null,
  icon: null,
  accentColor: '#2563eb',
  accentColorDark: '#60a5fa',
  colorScheme: 'auto',
  footerText: '',
  cookieNotice: '',
};
const config: OperationsConfig = {
  historyDays: 90,
  auditDays: 365,
  archiveDays: 365,
  archiveEnabled: true,
  alertRules: [
    {
      id: 'delivery',
      name: 'Delivery failures',
      kind: 'deliveryFailures',
      threshold: 5,
      windowMinutes: 15,
      cooldownMinutes: 30,
      enabled: true,
    },
  ],
};
const dataUrl = (mime: string, data: string) => `data:image/${mime};base64,${btoa(data)}`;
describe('independent brand input validation', () => {
  it('rejects executable images, external requests, malformed base64 and spoofed MIME', () => {
    expect(validBrandImage(dataUrl('svg+xml', '<svg onload="alert(1)"/>'))).toBe(false);
    expect(validBrandImage('https://tracker.example/logo.png')).toBe(false);
    expect(validBrandImage('data:image/png;base64,%%%%')).toBe(false);
    expect(validBrandImage(dataUrl('png', '<script>bad</script>'))).toBe(false);
    expect(validBrandImage(dataUrl('jpeg', '\x89PNG\r\n\x1a\n'))).toBe(false);
  });
  it('accepts declared raster signatures within the exact decoded byte limit', () => {
    expect(validBrandImage(dataUrl('png', '\x89PNG\r\n\x1a\n' + 'x'.repeat(MAX_BRAND_IMAGE_BYTES - 8)))).toBe(true);
    expect(validBrandImage(dataUrl('png', '\x89PNG\r\n\x1a\n' + 'x'.repeat(MAX_BRAND_IMAGE_BYTES - 7)))).toBe(false);
    expect(validBrandImage(dataUrl('jpeg', '\xff\xd8\xffrest'))).toBe(true);
    expect(validBrandImage(dataUrl('webp', 'RIFF1234WEBPdata'))).toBe(true);
  });
  it('requires usable identity and prevents CSS injection or oversized notices', () => {
    expect(validateBrand(brand)).toBeNull();
    expect(validateBrand({ ...brand, displayName: '  ' })).not.toBeNull();
    expect(validateBrand({ ...brand, accentColor: '#123;}' })).not.toBeNull();
    expect(validateBrand({ ...brand, footerText: 'x'.repeat(4097) })).not.toBeNull();
    expect(validateBrand({ ...brand, footerText: '邮'.repeat(1366) })).not.toBeNull();
    expect(validateBrand({ ...brand, displayName: 'Bricify\nMail' })).not.toBeNull();
    expect(validateBrand({ ...brand, logo: 'javascript:alert(1)' })).not.toBeNull();
  });
});
describe('retention and alert rules', () => {
  it('rejects silent no-retention values and invalid alert windows', () => {
    expect(validateConfig(config)).toBeNull();
    expect(validateConfig({ ...config, archiveDays: 0 })).not.toBeNull();
    expect(validateConfig({ ...config, auditDays: 1.5 })).not.toBeNull();
    expect(
      validateConfig({ ...config, alertRules: [{ ...config.alertRules[0], windowMinutes: 10081 }] }),
    ).not.toBeNull();
    expect(
      validateConfig({ ...config, alertRules: [{ ...config.alertRules[0], threshold: Number.NaN }] }),
    ).not.toBeNull();
    expect(validateConfig({ ...config, alertRules: [config.alertRules[0], config.alertRules[0]] })).not.toBeNull();
  });
  it('supports disk thresholds in bytes and renders Unix seconds without substituting missing data with zero', () => {
    expect(
      validateConfig({
        ...config,
        alertRules: [{ ...config.alertRules[0], kind: 'lowDiskSpace', threshold: 1024 ** 3 }],
      }),
    ).toBeNull();
    expect(time(1797120000)).toBe(new Date(1797120000 * 1000).toLocaleString());
    expect(count(undefined)).toBe('—');
    expect(count(0)).toBe('0');
  });
});

describe('backend status contract', () => {
  it('covers every persisted delivery, archive and alert status without claiming final delivery', () => {
    expect(HISTORY_STATUSES).toEqual(['accepted', 'transportAccepted', 'deferred', 'rejected', 'failed', 'info']);
    expect(ALERT_STATUSES).toEqual(['active', 'acknowledged', 'resolved']);
    expect(STATUS_LABELS).toEqual({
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
    });
    expect(HISTORY_STATUSES).not.toContain('delivered');
    expect(Object.values(STATUS_LABELS)).not.toContain('Delivered');
  });
});

it('renders large storage values and distinguishes missing measurements from zero', () => {
  expect(bytes(5 * 1024 ** 3)).toBe('5.0 GiB');
  expect(bytes(1024 ** 4)).toBe('1.0 TiB');
  expect(bytes(0)).toBe('0 B');
  expect(bytes(Number.NaN)).toBe('—');
  expect(bytes(undefined)).toBe('—');
});
it('shows threshold, unit and enabled changes before alert policies are saved', () => {
  const old = { ...config.alertRules[0], kind: 'lowDiskSpace' as const, threshold: 5 * 1024 ** 3 };
  const changed = { ...old, enabled: false, threshold: 1024 ** 3 };
  const diff = ruleChanges([old], [changed]).join(' ');
  expect(diff).toContain('5.0 GiB');
  expect(diff).toContain('1.0 GiB');
  expect(diff).toContain('disabled');
  expect(diff).toContain('current state');
  expect(ruleChanges([old], [])).toEqual([expect.stringContaining('Remove')]);
});
