// SPDX-License-Identifier: AGPL-3.0-only

import type { LayoutItem, LayoutSubItem, Schema } from '@/types/schema';

const child = (name: string, component: string): LayoutSubItem => ({
  type: 'link',
  name,
  viewName: `CustomComponent/${component}`,
});
const link = (name: string, icon: string, component: string): LayoutItem => ({
  link: { name, icon, viewName: `CustomComponent/${component}` },
});

/** Install our independently implemented workspace without changing server object definitions. */
export function operationsNavigation(schema: Schema): Schema {
  return {
    ...schema,
    layouts: schema.layouts.map((layout) => {
      if (layout.name === 'Management') {
        const items = layout.items
          .filter(
            (item) =>
              !('link' in item) ||
              !['CustomComponent/AllMail', 'CustomComponent/OperationsDashboard'].includes(item.link.viewName),
          )
          .map((item): LayoutItem => {
            if ('container' in item && item.container.name === 'Emails') {
              const existing = item.container.items.filter(
                (entry) =>
                  entry.type !== 'link' ||
                  ![
                    'CustomComponent/AllMail',
                    'CustomComponent/InboundHistory',
                    'CustomComponent/OutboundHistory',
                    'CustomComponent/MailArchive',
                  ].includes(entry.viewName),
              );
              return {
                container: {
                  ...item.container,
                  items: [
                    child('All mail', 'AllMail'),
                    child('Inbound history', 'InboundHistory'),
                    child('Outbound history', 'OutboundHistory'),
                    child('Archive', 'MailArchive'),
                    ...existing,
                  ],
                },
              };
            }
            if ('container' in item && item.container.name === 'Domains') {
              const existing = item.container.items.filter(
                (entry) => entry.type !== 'link' || entry.viewName !== 'CustomComponent/DomainHealth',
              );
              return { container: { ...item.container, items: [...existing, child('Domain health', 'DomainHealth')] } };
            }
            if ('container' in item && item.container.name === 'Observability') {
              const existing = item.container.items.filter(
                (entry) =>
                  entry.type !== 'link' ||
                  !['CustomComponent/OperationsAlerts', 'CustomComponent/OperationsAudit'].includes(entry.viewName),
              );
              return {
                container: {
                  ...item.container,
                  items: [...existing, child('Alerts', 'OperationsAlerts'), child('Audit', 'OperationsAudit')],
                },
              };
            }
            return item;
          });
        if (!items.some((item) => 'container' in item && item.container.name === 'Emails'))
          items.push({
            container: {
              name: 'Emails',
              icon: 'mail',
              items: [
                child('All mail', 'AllMail'),
                child('Inbound history', 'InboundHistory'),
                child('Outbound history', 'OutboundHistory'),
                child('Archive', 'MailArchive'),
              ],
            },
          });
        if (!items.some((item) => 'container' in item && item.container.name === 'Observability'))
          items.push({
            container: {
              name: 'Observability',
              icon: 'activity',
              items: [child('Alerts', 'OperationsAlerts'), child('Audit', 'OperationsAudit')],
            },
          });
        if (!items.some((item) => 'container' in item && item.container.name === 'Domains'))
          items.push({
            container: { name: 'Domains', icon: 'globe', items: [child('Domain health', 'DomainHealth')] },
          });
        return { ...layout, items: [link('Dashboard', 'layout-dashboard', 'OperationsDashboard'), ...items] };
      }
      if (layout.name === 'Settings') {
        const items = layout.items.filter(
          (item) =>
            !('link' in item) ||
            ![
              'x:Branding',
              'CustomComponent/OperationsBranding',
              'CustomComponent/OperationsRetention',
              'CustomComponent/OperationsAlertRules',
            ].includes(item.link.viewName),
        );
        return {
          ...layout,
          items: [
            ...items,
            link('History & archive retention', 'database', 'OperationsRetention'),
            link('Alert rules', 'triangle-alert', 'OperationsAlertRules'),
            link('Branding', 'palette', 'OperationsBranding'),
          ],
        };
      }
      return layout;
    }),
  };
}
