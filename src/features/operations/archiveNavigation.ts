// SPDX-License-Identifier: AGPL-3.0-only
import type { OperationsRecord } from './api';
export type ArchiveNeighbour =
  { kind: 'record'; record: OperationsRecord } | { kind: 'page'; page: number; edge: 'first' | 'last' };
export function archiveNeighbour(
  rows: OperationsRecord[],
  selectedId: string | null,
  page: number,
  total: number,
  limit: number,
  delta: -1 | 1,
): ArchiveNeighbour | null {
  const index = rows.findIndex((row) => row.id === selectedId);
  if (index < 0) return null;
  const adjacent = rows[index + delta];
  if (adjacent) return { kind: 'record', record: adjacent };
  if (delta === -1 && page > 0) return { kind: 'page', page: page - 1, edge: 'last' };
  if (delta === 1 && (page + 1) * limit < total) return { kind: 'page', page: page + 1, edge: 'first' };
  return null;
}
