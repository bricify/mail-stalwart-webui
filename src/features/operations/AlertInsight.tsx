// SPDX-License-Identifier: AGPL-3.0-only

import { Link } from 'react-router-dom';
import { alertActivityLink, type AlertRecord } from './alertEvidence';
import { ALERT_KINDS, bytes, count, time } from './model';

function observed(kind: string | undefined, value: number): string {
  return kind === 'lowDiskSpace' ? bytes(value) : count(value);
}

export function AlertInsight({ record }: { record: AlertRecord }) {
  const trigger = record.trigger;
  const latest = record.latestEvaluation;
  const resolution = record.resolutionReason
    ? ({
        conditionCleared: 'Condition cleared',
        ruleChanged: 'Rule changed',
        ruleDisabled: 'Rule disabled',
        ruleRemoved: 'Rule removed',
      }[record.resolutionReason] ?? record.resolutionReason)
    : record.resolution;
  return (
    <section className="space-y-4 border-t pt-4" aria-labelledby="alert-evidence-title">
      <h3 id="alert-evidence-title" className="text-sm font-medium">
        Trigger evidence
      </h3>
      {trigger ? (
        <>
          <dl className="grid grid-cols-[minmax(6rem,9rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs">
            <dt className="text-muted-foreground">Rule at trigger</dt>
            <dd className="break-words">
              {trigger.rule.name} · {ALERT_KINDS[trigger.rule.kind as keyof typeof ALERT_KINDS] ?? trigger.rule.kind}
            </dd>
            <dt className="text-muted-foreground">Triggered</dt>
            <dd>{time(trigger.at)}</dd>
            <dt className="text-muted-foreground">Trigger value</dt>
            <dd>{observed(trigger.rule.kind, trigger.value)}</dd>
            <dt className="text-muted-foreground">Trigger threshold</dt>
            <dd>
              {trigger.rule.kind === 'lowDiskSpace' ? 'Below' : 'At least'}{' '}
              {observed(trigger.rule.kind, trigger.threshold)}
            </dd>
            <dt className="text-muted-foreground">Measurement</dt>
            <dd>
              {trigger.measurement === 'live'
                ? 'Live measurement; no event window'
                : `${trigger.windowMinutes} minute event window`}
            </dd>
            {trigger.measurement === 'events' && (
              <>
                <dt className="text-muted-foreground">Evidence window</dt>
                <dd>
                  {time(trigger.after)} – {time(trigger.before)} (end exclusive)
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">Repeat cooldown</dt>
            <dd>{trigger.rule.cooldownMinutes} minutes</dd>
          </dl>
          {trigger.truncated && (
            <p role="status" className="text-xs text-warning">
              Trigger evidence reached the collection budget; observed counts may be incomplete.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            The trigger snapshot is retained after acknowledgement, rule changes and recovery.
          </p>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          This older alert has no retained trigger snapshot. Its original value and exact event window cannot be
          reconstructed from the latest observation.
        </p>
      )}
      {latest && (
        <p className="text-xs text-muted-foreground">
          Latest evaluation {time(latest.at)}: {observed(latest.rule.kind, latest.value)}; threshold{' '}
          {observed(latest.rule.kind, latest.threshold)} ·{' '}
          {latest.triggered ? 'condition still met' : 'condition not met'}. This is separate from the trigger value.
        </p>
      )}
      {resolution && (
        <p className="text-xs">
          <span className="text-muted-foreground">Resolution: </span>
          {resolution}
          {record.resolvedAt ? ` · ${time(record.resolvedAt)}` : ''}. A disabled or removed rule does not prove the
          underlying service recovered.
        </p>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
        <Link to={alertActivityLink(record)} className="text-brand-text underline-offset-4 hover:underline">
          {trigger?.measurement === 'events'
            ? 'Inspect trigger window'
            : trigger?.measurement === 'live'
              ? 'Inspect current measurement'
              : 'Browse related activity'}
        </Link>
        <Link
          to="/Settings/CustomComponent/OperationsAlertRules"
          className="text-muted-foreground underline-offset-4 hover:underline"
        >
          Current rules
        </Link>
      </div>
    </section>
  );
}
