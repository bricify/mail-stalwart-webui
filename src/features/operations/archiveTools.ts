// SPDX-License-Identifier: AGPL-3.0-only
import { apiFetch } from '@/services/api';
import type { OperationsRecord, OperationsBrand } from './api';

export function archiveAttachmentFilename(name: string): string {
  return (
    Array.from(name || 'attachment')
      .map((char) => {
        const code = char.codePointAt(0)!;
        return code < 32 || (code >= 127 && code <= 159) || char === '/' || char === '\\' ? '_' : char;
      })
      .slice(0, 200)
      .join('')
      .trim() || 'attachment'
  );
}

export async function archiveAttachmentDownload(archiveId: string, partId: string): Promise<Blob> {
  const response = await apiFetch(
    `/api/operations/archive/${encodeURIComponent(archiveId)}/attachments/${encodeURIComponent(partId)}/download`,
  );
  return response.blob();
}

const ACTIONS: Record<string, string> = {
  'operations.query': 'Mail operations records query',
  'operations.message.trace': 'Message delivery timeline access',
  'operations.domain.health': 'Domain DNS health check',
  'operations.archive.read': 'Archived message access',
  'operations.archive.export': 'Archived message EML export',
  'operations.archive.attachment.export': 'Archived attachment export',
  'operations.alert.ack': 'Alert acknowledgement',
  'operations.config.update': 'Mail operations settings update',
  'operations.branding.update': 'Mail branding update',
  'mail.read': 'Read mailbox messages with privileged access',
  'mail.download': 'Downloaded mailbox content with privileged access',
};
export const auditActionLabel = (action?: string) =>
  action
    ? Object.hasOwn(ACTIONS, action)
      ? ACTIONS[action]
      : 'Recorded administrator action'
    : 'Administrator action';

const RECORD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ROUTES: Record<string, string> = {
  dashboard: 'OperationsDashboard',
  inbound: 'InboundHistory',
  outbound: 'OutboundHistory',
  events: 'OperationsEvents',
  archive: 'MailArchive',
  alerts: 'OperationsAlerts',
  audit: 'OperationsAudit',
};
/** Link only known operations and validated identifiers. A target is never treated as a URL. */
export function auditTargetLink(
  record: Pick<OperationsRecord, 'action' | 'target'>,
): { href: string; label: string } | null {
  const { action, target } = record;
  if (!target) return null;
  let archiveId: string | undefined;
  if (['operations.archive.read', 'operations.archive.export'].includes(action ?? '') && RECORD_ID.test(target))
    archiveId = target;
  if (action === 'operations.archive.attachment.export')
    archiveId = /^([A-Za-z0-9_-]{1,64})\/attachments\/(?:0|[1-9]\d{0,9})$/.exec(target)?.[1];
  if (archiveId)
    return {
      href: `/Management/CustomComponent/MailArchive?selected=${encodeURIComponent(archiveId)}`,
      label: 'Open archived message',
    };
  if (action === 'operations.message.trace' && RECORD_ID.test(target))
    return {
      href: `/Management/CustomComponent/OperationsEvents?selected=${encodeURIComponent(target)}`,
      label: 'Open message timeline',
    };
  if (action === 'operations.alert.ack' && RECORD_ID.test(target))
    return {
      href: `/Management/CustomComponent/OperationsAlerts?selected=${encodeURIComponent(target)}`,
      label: 'Open alert',
    };
  if (action === 'operations.query' && Object.hasOwn(ROUTES, target))
    return { href: `/Management/CustomComponent/${ROUTES[target]}`, label: 'Open collection' };
  if (action === 'operations.config.update' && target === 'operations')
    return { href: '/Settings/CustomComponent/OperationsRetention', label: 'Open operations settings' };
  if (action === 'operations.branding.update' && target === 'branding')
    return { href: '/Settings/CustomComponent/OperationsBranding', label: 'Open branding' };
  if (action === 'operations.domain.health' && target === 'registered domains')
    return { href: '/Management/CustomComponent/DomainHealth', label: 'Open domain health' };
  return null;
}

export function brandChangeSummary(initial: OperationsBrand, draft: OperationsBrand): string[] {
  const changes: string[] = [];
  const text = (value: string) =>
    Array.from(value).length > 160 ? `${Array.from(value).slice(0, 160).join('')}…` : value || '(empty)';
  for (const [key, label] of [
    ['displayName', 'Display name'],
    ['accentColor', 'Accent colour'],
    ['accentColorDark', 'Dark-mode accent'],
    ['colorScheme', 'Default colour scheme'],
  ] as const) {
    if (initial[key] !== draft[key]) changes.push(`${label}: ${text(initial[key])} → ${text(draft[key])}`);
  }
  for (const [key, label] of [
    ['logo', 'Logo'],
    ['logoDark', 'Dark-mode logo'],
    ['icon', 'Browser icon'],
  ] as const) {
    if (initial[key] !== draft[key])
      changes.push(`${label}: ${draft[key] ? (initial[key] ? 'replace image' : 'add image') : 'remove image'}`);
  }
  for (const [key, label] of [
    ['footerText', 'Footer text'],
    ['cookieNotice', 'Cookie notice'],
  ] as const) {
    if (initial[key] !== draft[key]) changes.push(`${label}: ${text(initial[key])} → ${text(draft[key])}`);
  }
  return changes;
}
