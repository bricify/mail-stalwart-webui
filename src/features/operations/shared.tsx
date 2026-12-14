// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/jmapErrors';
import { time, STATUS_LABELS } from './model';

export function AccessDenied() {
  return (
    <p role="alert" className="py-6 text-sm text-destructive">
      You need impersonation and account query permissions to access mail operations.
    </p>
  );
}
export function WorkspaceHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
      <div className="space-y-1">
        <h1 className="page-title">{title}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </header>
  );
}
export function Coverage({ start }: { start: number | null | undefined }) {
  return (
    <p className="text-xs text-muted-foreground">
      {start
        ? `Recorded since ${time(start)}. Earlier activity is not included.`
        : 'History coverage is not available yet.'}
    </p>
  );
}
export function QueryState({ loading, error, retry }: { loading?: boolean; error?: unknown; retry?: () => void }) {
  return (
    <>
      {loading && (
        <p role="status" className="py-3 text-sm text-muted-foreground">
          Loading…
        </p>
      )}
      {!!error && (
        <div role="alert" className="flex flex-wrap items-center gap-3 py-3 text-sm text-destructive">
          <span>{errorMessage(error)}</span>
          {retry && (
            <Button variant="outline" size="sm" onClick={retry}>
              Retry
            </Button>
          )}
        </div>
      )}
    </>
  );
}
export function Status({ value }: { value: string | undefined }) {
  const tone =
    value && ['failed', 'rejected', 'active'].includes(value)
      ? 'text-destructive'
      : value && ['deferred', 'partial', 'acknowledged'].includes(value)
        ? 'text-warning'
        : value === 'unknown'
          ? 'text-muted-foreground'
          : 'text-foreground';
  return <span className={`font-medium ${tone}`}>{value ? (STATUS_LABELS[value] ?? value) : '—'}</span>;
}

export function CollectionNotice({ truncated, warnings }: { truncated?: boolean; warnings?: string[] }) {
  return (
    <>
      {truncated && (
        <p role="status" className="text-sm text-muted-foreground">
          This result reached the collection limit. Narrow the date range or search to inspect more activity. Totals may
          be incomplete.
        </p>
      )}
      {warnings?.map((warning, index) => (
        <p
          role="status"
          className={warning.includes('transactional') ? 'text-xs text-muted-foreground' : 'text-sm text-destructive'}
          key={index}
        >
          {warning}
        </p>
      ))}
    </>
  );
}
