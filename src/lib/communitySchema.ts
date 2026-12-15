// SPDX-License-Identifier: AGPL-3.0-only

import { isLinkEnterprise } from '@/lib/layout';
import type { LayoutItem, LayoutSubItem, Schema } from '@/types/schema';

/** Remove unavailable navigation while preserving the server's object definitions. */
export function communitySchema(schema: Schema): Schema {
  function prune(items: LayoutSubItem[]): LayoutSubItem[] {
    return items.flatMap((item): LayoutSubItem[] => {
      if (item.type === 'link') return isLinkEnterprise(schema, item.viewName) ? [] : [item];
      const children = prune(item.items);
      return children.length ? [{ ...item, items: children }] : [];
    });
  }

  return {
    ...schema,
    layouts: schema.layouts
      .map((layout) => ({
        ...layout,
        items: layout.items.flatMap((item): LayoutItem[] => {
          if ('link' in item) return isLinkEnterprise(schema, item.link.viewName) ? [] : [item];
          const children = prune(item.container.items);
          return children.length ? [{ container: { ...item.container, items: children } }] : [];
        }),
      }))
      .filter((layout) => layout.items.length > 0),
  };
}
