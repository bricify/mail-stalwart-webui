// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from 'vitest';
import { communitySchema } from './communitySchema';
import type { Schema } from '@/types/schema';

it('removes enterprise links and empty nested containers while retaining community objects', () => {
  const schema = {
    objects: {
      'x:QueuedMessage': { type: 'object', permissionPrefix: 'sysQueuedMessage' },
      'x:Trace': { type: 'object', permissionPrefix: 'sysTrace', enterprise: true },
      'x:Trace/Inbound': { type: 'view', objectName: 'x:Trace' },
    },
    layouts: [
      {
        name: 'Management',
        icon: 'mail',
        items: [
          {
            container: {
              name: 'Emails',
              icon: 'mail',
              items: [
                { type: 'link', name: 'Queued', viewName: 'x:QueuedMessage' },
                {
                  type: 'container',
                  name: 'History',
                  items: [{ type: 'link', name: 'Inbound', viewName: 'x:Trace/Inbound' }],
                },
              ],
            },
          },
        ],
      },
    ],
  } as unknown as Schema;
  const result = communitySchema(schema);
  expect(result.layouts[0].items).toEqual([
    {
      container: {
        name: 'Emails',
        icon: 'mail',
        items: [{ type: 'link', name: 'Queued', viewName: 'x:QueuedMessage' }],
      },
    },
  ]);
  expect(result.objects).toBe(schema.objects);
  expect(schema.layouts[0].items[0]).toHaveProperty('container.items.length', 2);
});
