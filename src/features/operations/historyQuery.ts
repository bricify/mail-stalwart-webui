// SPDX-License-Identifier: AGPL-3.0-only
import { EMPTY_FILTERS, type OperationsFilters } from './api';
export function readOperationsFilters(params: URLSearchParams): OperationsFilters {
  const filters = { ...EMPTY_FILTERS };
  for (const key of Object.keys(EMPTY_FILTERS) as (keyof OperationsFilters)[]) filters[key] = params.get(key) ?? '';
  if (params.has('queueId')) filters.queueId = params.get('queueId') ?? '';
  if (params.has('spanId')) filters.spanId = params.get('spanId') ?? '';
  if (params.has('messageId')) filters.messageId = params.get('messageId') ?? '';
  if (params.has('category')) filters.category = params.get('category') ?? '';
  if (params.has('afterTs')) filters.after = params.get('afterTs') ?? '';
  if (params.has('beforeTs')) filters.before = params.get('beforeTs') ?? '';
  return filters;
}
export function operationPage(params: URLSearchParams): number {
  const page = Number(params.get('page'));
  return Number.isSafeInteger(page) && page > 0 ? page - 1 : 0;
}
export function updateOperationsQuery(
  params: URLSearchParams,
  changes: Record<string, string | null>,
): URLSearchParams {
  const next = new URLSearchParams(params);
  if ('after' in changes) next.delete('afterTs');
  if ('before' in changes) next.delete('beforeTs');
  for (const [key, value] of Object.entries(changes)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  return next;
}
