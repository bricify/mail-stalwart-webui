// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import { summarizeDelivery } from './stages';
describe('SMTP probe evidence', () => {
  it('does not treat a clean QUIT as recipient acceptance or message delivery', () => {
    expect(summarizeDelivery([{ type: 'quitCompleted', elapsed: 1 }, { type: 'completed' }]).recipientAccepted).toBe(
      false,
    );
  });
  it('reports only recipient acceptance when RCPT succeeded', () => {
    expect(
      summarizeDelivery([
        { type: 'rcptToSuccess', elapsed: 1 },
        { type: 'quitCompleted', elapsed: 1 },
      ]),
    ).toEqual({ attempts: 0, recipientAccepted: true });
  });
});
