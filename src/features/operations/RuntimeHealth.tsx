// SPDX-License-Identifier: AGPL-3.0-only

import { Link } from 'react-router-dom';
import { time } from './model';
import type { DomainHealthReport } from './api';

type HealthStatus = 'pass' | 'warning' | 'fail' | 'unknown';
interface RuntimeCertificate {
  fingerprint: string;
  subject?: string;
  issuer?: string;
  notBefore?: number;
  notAfter?: number;
  daysRemaining?: number;
  hostnames: string[];
  subjectAlternativeNames?: string[];
  status: HealthStatus;
  details: string;
  selfSigned?: boolean;
}
interface RuntimeRoute {
  name: string;
  type: 'local' | 'mx' | 'relay';
  host?: string;
  port?: number;
  implicitTls?: boolean;
  certificateValidation?: boolean;
  authenticationConfigured?: boolean;
  status: HealthStatus;
  details: string;
}
export type RuntimeHealthReport = DomainHealthReport & {
  tls?: {
    checkedAt: number;
    status: HealthStatus;
    certificates: RuntimeCertificate[];
    truncated: boolean;
    scope: string;
  };
  routing?: {
    checkedAt: number;
    status: HealthStatus;
    conditions: number;
    defaultTarget: string | null;
    branches: { order: number; target: string | null; status: HealthStatus; details: string }[];
    routes: RuntimeRoute[];
    truncated: boolean;
    scope: string;
  };
};
const TONE = {
  pass: 'text-success',
  warning: 'text-warning',
  fail: 'text-destructive',
  unknown: 'text-muted-foreground',
};
function Result({ status }: { status: HealthStatus }) {
  return (
    <span className={`text-xs font-medium ${TONE[status]}`}>
      {
        { pass: 'Loaded / checked', warning: 'Review configuration', fail: 'Needs attention', unknown: 'Not verified' }[
          status
        ]
      }
    </span>
  );
}

export function RuntimeHealth({ report }: { report: RuntimeHealthReport }) {
  return (
    <div className="space-y-7">
      <section className="min-w-0 border-t pt-6" aria-labelledby="runtime-tls-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="runtime-tls-title" className="section-title">
            Internal listener certificates
          </h2>
          <Link to="/Settings/x:Certificate" className="text-xs text-brand-text hover:underline">
            Certificate settings
          </Link>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Public certificate metadata loaded by Stalwart itself. The public HTTPS site may serve a different certificate
          through Traefik or another reverse proxy.
        </p>
        {report.tls ? (
          <>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <Result status={report.tls.status} />
              Observed {time(report.tls.checkedAt)}
            </p>
            {report.tls.truncated && (
              <p className="mt-2 text-xs text-warning">Only a bounded subset of runtime certificates is shown.</p>
            )}
            {!report.tls.certificates.length && (
              <p className="py-4 text-sm text-muted-foreground">
                No runtime certificate metadata is available. Public TLS health is unknown.
              </p>
            )}
            <div className="divide-y">
              {report.tls.certificates.map((certificate) => (
                <article key={certificate.fingerprint} className="min-w-0 py-5">
                  <div className="flex flex-wrap justify-between gap-3">
                    <h3 className="break-all text-sm font-medium">
                      {certificate.hostnames.map((name) => (name === '*' ? 'Default / fallback' : name)).join(', ') ||
                        'Runtime leaf'}
                    </h3>
                    <Result status={certificate.status} />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">{certificate.details}</p>
                  <dl className="mt-3 grid grid-cols-[minmax(6rem,9rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs">
                    <dt className="text-muted-foreground">Valid from</dt>
                    <dd>{time(certificate.notBefore)}</dd>
                    <dt className="text-muted-foreground">Expires</dt>
                    <dd>
                      {time(certificate.notAfter)}
                      {typeof certificate.daysRemaining === 'number'
                        ? ` · ${certificate.daysRemaining} days remaining`
                        : ''}
                    </dd>
                    <dt className="text-muted-foreground">DNS names</dt>
                    <dd className="break-all">{certificate.subjectAlternativeNames?.join(', ') || 'Not available'}</dd>
                  </dl>
                  <details className="mt-3 text-xs text-muted-foreground">
                    <summary className="w-fit cursor-pointer py-1">Certificate identity</summary>
                    <dl className="mt-2 space-y-1">
                      <dt>Subject</dt>
                      <dd className="break-all">{certificate.subject || '—'}</dd>
                      <dt>Issuer</dt>
                      <dd className="break-all">{certificate.issuer || '—'}</dd>
                      <dt>SHA-256 fingerprint</dt>
                      <dd className="break-all font-mono">{certificate.fingerprint}</dd>
                    </dl>
                  </details>
                </article>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{report.tls.scope}</p>
          </>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">
            This server did not return live certificate data. No TLS verdict is available.
          </p>
        )}
      </section>
      <section className="min-w-0 border-t pt-6" aria-labelledby="runtime-routing-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="runtime-routing-title" className="section-title">
            Live outbound routing
          </h2>
          <Link to="/Settings/x:MtaOutboundStrategy" className="text-xs text-brand-text hover:underline">
            Routing policy
          </Link>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Loaded routing targets and transport settings. Per-recipient selection and delivery results are shown in each
          message timeline.
        </p>
        {report.routing ? (
          <>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <Result status={report.routing.status} />
              Observed {time(report.routing.checkedAt)} · {report.routing.conditions} conditional branches
            </p>
            {report.routing.truncated && (
              <p className="mt-2 text-xs text-warning">Only a bounded subset of routing targets is shown.</p>
            )}
            <ul className="my-4 space-y-2 text-xs">
              {report.routing.branches.map((branch) => (
                <li key={branch.order} className="min-w-0">
                  <span className="font-medium">
                    {branch.order === 0 ? 'ELSE' : `Branch ${branch.order}`} → {branch.target ?? 'Dynamic target'}
                  </span>{' '}
                  · <Result status={branch.status} />
                  <p className="mt-1 text-muted-foreground">{branch.details}</p>
                </li>
              ))}
            </ul>
            <div className="divide-y">
              {report.routing.routes.map((route) => (
                <article key={route.name} className="min-w-0 py-4">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="break-all text-sm font-medium">
                      {route.name} ·{' '}
                      {route.type === 'local' ? 'Local delivery' : route.type === 'mx' ? 'Recipient MX' : 'Relay'}
                    </h3>
                    <Result status={route.status} />
                  </div>
                  {route.type === 'relay' && (
                    <dl className="mt-3 grid grid-cols-[minmax(7rem,10rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs">
                      <dt className="text-muted-foreground">Endpoint</dt>
                      <dd className="break-all font-mono">
                        {route.host}:{route.port}
                      </dd>
                      <dt className="text-muted-foreground">TLS mode</dt>
                      <dd>{route.implicitTls ? 'Implicit TLS' : 'STARTTLS / transport policy'}</dd>
                      <dt className="text-muted-foreground">Certificate checks</dt>
                      <dd>{route.certificateValidation ? 'Enabled when TLS is used' : 'Disabled for this route'}</dd>
                      <dt className="text-muted-foreground">Authentication</dt>
                      <dd>{route.authenticationConfigured ? 'Configured · credentials hidden' : 'Not configured'}</dd>
                    </dl>
                  )}
                  <p className="mt-2 text-xs text-muted-foreground">{route.details}</p>
                </article>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{report.routing.scope}</p>
          </>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">
            This server did not return live routing data. No active route was inferred from a saved form.
          </p>
        )}
      </section>
    </div>
  );
}
