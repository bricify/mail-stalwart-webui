// SPDX-License-Identifier: AGPL-3.0-only

import { useOperationsAccess } from './access';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { PageProps } from '@/extensions/types';
import { getConfig, saveConfig, type AlertRule, type OperationsConfig } from './api';
import { ALERT_KINDS, validateConfig } from './model';
import { AccessDenied, QueryState, WorkspaceHeader } from './shared';

export function OperationsSettingsPage({ viewName }: PageProps) {
  const access = useOperationsAccess();
  const config = useQuery({
    queryKey: ['operations', access.identity, 'config'],
    enabled: access.permitted,
    queryFn: ({ signal }) => getConfig(signal),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  if (!access.permitted) return <AccessDenied />;
  const rules = viewName.endsWith('OperationsAlertRules');
  return (
    <div className="space-y-5 py-4">
      <WorkspaceHeader
        title={rules ? 'Alert rules' : 'History & archive retention'}
        description={
          rules
            ? 'Create in-app alerts for mail delivery, queue, storage and security conditions.'
            : 'Choose how long to retain delivery history, administrator actions and independent message copies.'
        }
      />
      <QueryState loading={config.isPending} error={config.error} retry={() => void config.refetch()} />
      {config.data && (
        <ConfigForm key={`${viewName}-${config.dataUpdatedAt}`} initial={config.data} rulesOnly={rules} />
      )}
    </div>
  );
}
function ConfigForm({ initial, rulesOnly }: { initial: OperationsConfig; rulesOnly: boolean }) {
  const access = useOperationsAccess();
  const client = useQueryClient();
  const [draft, setDraft] = useState<OperationsConfig>(() => structuredClone(initial));
  const [validation, setValidation] = useState('');
  const save = useMutation({
    mutationFn: saveConfig,
    onSuccess: async (data) => {
      client.setQueryData(['operations', access.identity, 'config'], data);
      await client.invalidateQueries({ queryKey: ['operations', access.identity] });
    },
  });
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const updateRule = (index: number, update: Partial<AlertRule>) => {
    setDraft({
      ...draft,
      alertRules: draft.alertRules.map((rule, i) => (i === index ? { ...rule, ...update } : rule)),
    });
    save.reset();
  };
  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        const error = validateConfig(draft);
        setValidation(error ?? '');
        if (!error) save.mutate(draft);
      }}
    >
      {!access.canConfigure && (
        <p role="status" className="text-sm text-muted-foreground">
          Read-only. Security settings permission is required to change these settings.
        </p>
      )}
      {!rulesOnly ? (
        <fieldset disabled={!access.canConfigure || save.isPending} className="max-w-3xl space-y-5">
          <legend className="sr-only">Retention</legend>
          {(
            [
              ['historyDays', 'Delivery history', 'Receive and delivery events, including failed attempts.'],
              ['auditDays', 'Administrator audit', 'Configuration changes, archive access and export activity.'],
              ['archiveDays', 'Archived messages', 'Original accepted messages, retained independently of mailboxes.'],
            ] as const
          ).map(([key, name, hint]) => (
            <div className="grid gap-3 border-b pb-5 sm:grid-cols-[1fr_10rem]" key={key}>
              <label htmlFor={key}>
                <span className="text-sm font-medium">{name}</span>
                <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id={key}
                  type="number"
                  min={1}
                  max={36500}
                  step={1}
                  value={draft[key]}
                  onChange={(event) => {
                    setDraft({ ...draft, [key]: Number(event.target.value) });
                    save.reset();
                  }}
                />
                <span className="text-sm text-muted-foreground">days</span>
              </div>
            </div>
          ))}
          <label className="flex items-start gap-3">
            <input
              className="mt-1 accent-primary"
              type="checkbox"
              checked={draft.archiveEnabled}
              onChange={(event) => {
                setDraft({ ...draft, archiveEnabled: event.target.checked });
                save.reset();
              }}
            />
            <span>
              <span className="text-sm font-medium">Archive new messages</span>
              <p className="mt-1 text-xs text-muted-foreground">
                Keep independent copies of accepted messages. Disabling capture does not remove existing copies.
              </p>
            </span>
          </label>
          <p className="text-xs text-muted-foreground">
            Retention changes apply to new records. Existing records keep their original expiry. Expired records and
            message copies are cleaned automatically; live mailbox messages are not affected.
          </p>
        </fieldset>
      ) : (
        <fieldset disabled={!access.canConfigure || save.isPending} className="space-y-5">
          <legend className="sr-only">Alert rules</legend>
          <p className="text-sm text-muted-foreground">
            Alerts appear under Management → Observability → Alerts. This release does not send notifications to
            external services.
          </p>
          {draft.alertRules.map((rule, index) => (
            <section className="space-y-4 border-b pb-5" key={rule.id}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    className="accent-primary"
                    type="checkbox"
                    checked={rule.enabled}
                    onChange={(event) => updateRule(index, { enabled: event.target.checked })}
                  />
                  Enabled
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDraft({ ...draft, alertRules: draft.alertRules.filter((_, i) => i !== index) });
                    save.reset();
                  }}
                >
                  Remove rule
                </Button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <label className="space-y-1 text-xs text-muted-foreground">
                  Name
                  <Input
                    value={rule.name}
                    maxLength={128}
                    className="text-foreground"
                    required
                    onChange={(event) => updateRule(index, { name: event.target.value })}
                  />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Condition
                  <select
                    className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground"
                    value={rule.kind}
                    onChange={(event) => updateRule(index, { kind: event.target.value as AlertRule['kind'] })}
                  >
                    {Object.entries(ALERT_KINDS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {(['threshold', 'windowMinutes', 'cooldownMinutes'] as const).map((key) => (
                  <label key={key} className="space-y-1 text-xs text-muted-foreground">
                    {
                      {
                        threshold: rule.kind === 'lowDiskSpace' ? 'Free space below (bytes)' : 'Threshold',
                        windowMinutes: 'Window (minutes)',
                        cooldownMinutes: 'Cooldown (minutes)',
                      }[key]
                    }
                    <Input
                      className="text-foreground"
                      type="number"
                      required
                      min={1}
                      max={key === 'threshold' ? Number.MAX_SAFE_INTEGER : 10080}
                      step={1}
                      value={rule[key]}
                      onChange={(event) => updateRule(index, { [key]: Number(event.target.value) })}
                    />
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {rule.kind === 'lowDiskSpace'
                  ? 'Triggers when available disk space falls below the threshold in bytes.'
                  : rule.kind === 'queueBacklog'
                    ? 'Checks the current queue size and triggers at or above threshold.'
                    : 'Counts matching events within the selected window and triggers at or above threshold.'}{' '}
                Cooldown limits repeated alerts.
              </p>
            </section>
          ))}
          {!draft.alertRules.length && <p className="py-6 text-sm text-muted-foreground">No alert rules configured.</p>}
          <Button
            type="button"
            variant="outline"
            disabled={draft.alertRules.length >= 64}
            onClick={() => {
              setDraft({
                ...draft,
                alertRules: [
                  ...draft.alertRules,
                  {
                    id: crypto.randomUUID(),
                    name: 'Delivery failures',
                    kind: 'deliveryFailures',
                    threshold: 5,
                    windowMinutes: 15,
                    cooldownMinutes: 30,
                    enabled: true,
                  },
                ],
              });
              save.reset();
            }}
          >
            Add rule
          </Button>
        </fieldset>
      )}
      {validation && (
        <p role="alert" className="text-sm text-destructive">
          {validation}
        </p>
      )}
      <QueryState error={save.error} />
      {save.isSuccess && (
        <p role="status" className="text-sm">
          Settings saved.
        </p>
      )}
      <div className="flex items-center gap-3 border-t pt-5">
        <Button type="submit" disabled={!access.canConfigure || !dirty || save.isPending}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={!dirty || save.isPending}
          onClick={() => {
            setDraft(structuredClone(initial));
            setValidation('');
            save.reset();
          }}
        >
          Reset
        </Button>
      </div>
    </form>
  );
}
