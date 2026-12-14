// SPDX-License-Identifier: AGPL-3.0-only

import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check, CircleAlert, CircleHelp, RefreshCw, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useOperationsAccess } from './access';
import { getDomainHealth, type DomainHealthCheck } from './api';
import { time } from './model';
import { AccessDenied, QueryState, WorkspaceHeader } from './shared';
import { RuntimeHealth } from './RuntimeHealth';

const LABELS = { pass: 'Matches', fail: 'Needs attention', warning: 'Review policy', unknown: 'Not verified' };
function CheckResult({ check }: { check: DomainHealthCheck }) {
  const Icon = { pass: Check, fail: ShieldAlert, warning: CircleAlert, unknown: CircleHelp }[check.status];
  const tone = {
    pass: 'text-success',
    fail: 'text-destructive',
    warning: 'text-warning',
    unknown: 'text-muted-foreground',
  }[check.status];
  return (
    <section className="grid min-w-0 gap-3 border-b py-5 lg:grid-cols-[10rem_minmax(0,1fr)]">
      <div>
        <h3 className="text-sm font-semibold uppercase">{check.type}</h3>
        <span className={`mt-1 inline-flex items-center gap-1.5 text-xs ${tone}`}>
          <Icon className="size-3.5" aria-hidden="true" />
          {LABELS[check.status]}
        </span>
      </div>
      <div className="min-w-0 space-y-2">
        <p className="break-all font-mono text-xs">{check.name}</p>
        <p className="text-sm text-muted-foreground">{check.details}</p>
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">Expected and observed DNS records</summary>
          <dl className="mt-3 space-y-2">
            <dt className="font-medium">Expected</dt>
            <dd className="whitespace-pre-wrap break-all font-mono text-muted-foreground">
              {check.expected.join('\n') || 'No exact value required'}
            </dd>
            <dt className="font-medium">Observed</dt>
            <dd className="whitespace-pre-wrap break-all font-mono text-muted-foreground">
              {check.observed.join('\n') || 'No record returned'}
            </dd>
          </dl>
        </details>
      </div>
    </section>
  );
}

export function DomainHealthPage() {
  const access = useOperationsAccess();
  const query = useQuery({
    queryKey: ['operations', access.identity, 'domain-health'],
    enabled: access.permitted,
    queryFn: ({ signal }) => getDomainHealth(signal),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  if (!access.permitted) return <AccessDenied />;
  return (
    <div className="min-w-0 space-y-6 py-4">
      <WorkspaceHeader
        title="Domain health"
        description="Check published DNS against this server’s local signing keys and domain policy."
      >
        <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw
            className={query.isFetching ? 'size-3.5 animate-spin motion-reduce:animate-none' : 'size-3.5'}
            aria-hidden="true"
          />
          Check DNS
        </Button>
      </WorkspaceHeader>
      <QueryState loading={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && (
        <>
          <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
            <p>Last DNS observation: {time(query.data.checkedAt)}</p>
            <p>Results may be cached for 30 seconds.</p>
          </div>
          <p className="text-sm text-muted-foreground">
            DNS records do not prove that a received message passed authentication. Check a received message’s original
            headers for that result.
          </p>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Check scope and limitations</summary>
            <p className="mt-2 max-w-4xl">{query.data.scope}</p>
          </details>
          {query.data.truncated && (
            <p role="status" className="text-sm text-warning">
              The check reached its time or domain limit. Some domains or selectors were not checked; their health is
              unknown.
            </p>
          )}
          {!query.data.domains.length && (
            <p className="py-6 text-sm text-muted-foreground">
              {query.data.truncated
                ? 'No enabled domains in the checked subset. Other configured domains may not have been checked.'
                : 'No enabled domains were found.'}
            </p>
          )}
          {query.data.domains.map((domain) => (
            <section key={domain.domain} className="min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                <h2 className="section-title">{domain.domain}</h2>
                <Link to="/Management/x:DkimSignature" className="text-xs text-brand-text hover:underline">
                  Manage signing keys
                </Link>
              </div>
              {domain.checks.map((check) => (
                <CheckResult key={`${check.type}-${check.name}`} check={check} />
              ))}
            </section>
          ))}
          <RuntimeHealth report={query.data} />
        </>
      )}
      <section className="space-y-4 border-t pt-6" aria-labelledby="connections-title">
        <h2 id="connections-title" className="section-title">
          Monitoring connections
        </h2>
        <dl className="grid gap-5 text-sm md:grid-cols-3">
          <div>
            <dt className="font-medium">SMTP2GO usage & delivery receipts</dt>
            <dd className="mt-1 text-xs text-muted-foreground">
              Not connected to this workspace. Quota and remote delivery results are unavailable; local submission
              counts are not your provider’s usage.
            </dd>
          </div>
          <div>
            <dt className="font-medium">External notifications</dt>
            <dd className="mt-1 text-xs text-muted-foreground">
              Not enabled in this rollout. In-app alerts remain available. An authorized HTTPS webhook can be configured
              on the independent probe later.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Independent availability probe</dt>
            <dd className="mt-1 text-xs text-muted-foreground">
              Second-host monitoring is not connected. HTTP and optional SMTP/TLS/certificate probes can be configured
              separately; this server cannot report its own host being offline.
            </dd>
          </div>
        </dl>
        <Link
          to="/Management/CustomComponent/OperationsAlerts"
          className="inline-block text-xs text-brand-text hover:underline"
        >
          View in-app alerts
        </Link>
      </section>
    </div>
  );
}
