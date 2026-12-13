// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from 'vitest';
import { resolvePage } from '@/extensions/pages';
import { isLinkVisible } from '@/lib/layout';
import { createPermissionCheckers } from '@/lib/permissions';
import type { Schema } from '@/types/schema';
import { operationsNavigation } from './navigation';

const schema = {
  objects: { 'x:Account': { type: 'object', permissionPrefix: 'sysAccount' } },
  schemas: {},
  fields: {},
  forms: {},
  lists: {},
  enums: {},
  layouts: [
    {
      name: 'Management',
      icon: 'monitor',
      items: [
        {
          container: {
            name: 'Emails',
            icon: 'mail',
            items: [{ type: 'link', name: 'Queued', viewName: 'x:QueuedMessage' }],
          },
        },
        { link: { name: 'All mail', icon: 'mail', viewName: 'CustomComponent/AllMail' } },
      ],
    },
    {
      name: 'Settings',
      icon: 'settings',
      items: [{ link: { name: 'Branding', icon: 'palette', viewName: 'x:Branding' } }],
    },
  ],
} as unknown as Schema;

describe('mail workspace navigation', () => {
  it('moves the current mail browser under Emails while retaining the bookmarked route and queue', () => {
    const result = operationsNavigation(schema);
    const management = result.layouts[0];
    expect(management.items[0]).toHaveProperty('link.viewName', 'CustomComponent/OperationsDashboard');
    expect(management.items.some((item) => 'link' in item && item.link.viewName === 'CustomComponent/AllMail')).toBe(
      false,
    );
    const emails = management.items.find((item) => 'container' in item && item.container.name === 'Emails');
    expect(emails).toHaveProperty('container.items.0.viewName', 'CustomComponent/AllMail');
    expect(emails).toHaveProperty('container.items.4.viewName', 'x:QueuedMessage');
    expect(result.layouts[1].items.some((item) => 'link' in item && item.link.viewName === 'x:Branding')).toBe(false);
    expect(JSON.stringify(result)).toContain('OperationsBranding');
    expect(schema.layouts[0].items).toHaveLength(2);
  });
  it('is idempotent when a session is reinitialized', () => {
    const first = operationsNavigation(schema);
    expect(operationsNavigation(first)).toEqual(first);
  });
  it('hides operations links and rejects direct routing when either required read permission is missing', () => {
    for (const permissions of [[], ['impersonate'], ['sysAccountQuery']]) {
      const checkers = createPermissionCheckers(permissions);
      expect(
        isLinkVisible(schema, 'CustomComponent/OperationsDashboard', checkers.canGet, checkers.hasPermission),
      ).toBe(false);
      expect(resolvePage(schema, 'CustomComponent/OperationsDashboard', undefined, checkers)).toEqual({
        kind: 'forbidden',
      });
    }
    const checkers = createPermissionCheckers(['impersonate', 'sysAccountQuery']);
    expect(isLinkVisible(schema, 'CustomComponent/OperationsDashboard', checkers.canGet, checkers.hasPermission)).toBe(
      true,
    );
    expect(resolvePage(schema, 'CustomComponent/OperationsDashboard', undefined, checkers).kind).toBe('route');
  });
  it('requires all mailbox data permissions before exposing All mail', () => {
    const partial = createPermissionCheckers(['impersonate', 'sysAccountQuery', 'sysAccountGet']);
    expect(isLinkVisible(schema, 'CustomComponent/AllMail', partial.canGet, partial.hasPermission)).toBe(false);
    const full = createPermissionCheckers([
      'impersonate',
      'sysAccountQuery',
      'sysAccountGet',
      'jmapEmailQuery',
      'jmapEmailGet',
    ]);
    expect(isLinkVisible(schema, 'CustomComponent/AllMail', full.canGet, full.hasPermission)).toBe(true);
  });
});
