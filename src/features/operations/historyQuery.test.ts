// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import { operationPage, readOperationsFilters, updateOperationsQuery } from './historyQuery';
describe('shareable mail operations queries', () => {
  it('preserves exact time bounds and exact queue IDs', () => {
    const params = new URLSearchParams(
      'after=2026-12-14T10%3A30%3A00%2B08%3A00&before=1797217200&queueId=q-1&category=deliveryFailure&page=3',
    );
    expect(readOperationsFilters(params)).toMatchObject({
      after: '2026-12-14T10:30:00+08:00',
      before: '1797217200',
      queueId: 'q-1',
      category: 'deliveryFailure',
    });
    expect(operationPage(params)).toBe(2);
    const next = updateOperationsQuery(params, { selected: 'q-1' });
    expect(next.get('page')).toBe('3');
    expect(next.get('before')).toBe('1797217200');
    expect(params.has('selected')).toBe(false);
  });
  it('resets legacy instant aliases when an operator changes date bounds', () => {
    const params = new URLSearchParams('afterTs=1797210000&beforeTs=1797217200&page=2');
    expect(readOperationsFilters(params).after).toBe('1797210000');
    const next = updateOperationsQuery(params, { after: '2026-12-14', before: '2026-12-15', page: null });
    expect(next.has('afterTs')).toBe(false);
    expect(next.has('beforeTs')).toBe(false);
    expect(next.has('page')).toBe(false);
    expect(operationPage(new URLSearchParams('page=3.5'))).toBe(0);
  });
});
