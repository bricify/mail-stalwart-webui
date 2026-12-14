// SPDX-License-Identifier: AGPL-3.0-only

import { useOperationsAccess } from './access';

import { useState } from 'react';
import { useUnsavedChangesGuard } from '@/components/forms/useUnsavedChangesGuard';
import { UnsavedChangesDialog } from '@/components/forms/UnsavedChangesDialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { PageProps } from '@/extensions/types';
import { getConfig, saveConfig, type AlertRule, type OperationsConfig } from './api';
import { ALERT_KINDS, validateConfig, ruleChanges } from './model';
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
  const [diskUnits, setDiskUnits] = useState<Record<string, number>>({});
  const [preset, setPreset] = useState<AlertRule['kind']>('deliveryFailures');
  const [validation, setValidation] = useState('');
  const save = useMutation({
    mutationFn: saveConfig,
    onSuccess: async (data) => {
      client.setQueryData(['operations', access.identity, 'config'], data);
      await client.invalidateQueries({ queryKey: ['operations', access.identity] });
    },
  });
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const guard = useUnsavedChangesGuard(dirty && !save.isSuccess);
  const updateRule = (index: number, update: Partial<AlertRule>) => {
    setDraft({
      ...draft,
      alertRules: draft.alertRules.map((rule, i) => (i === index ? { ...rule, ...update } : rule)),
    });
    save.reset();
  };
  const changedFields = (['historyDays', 'auditDays', 'archiveDays', 'archiveEnabled', 'alertRules'] as const).filter(
    (key) => JSON.stringify(draft[key]) !== JSON.stringify(initial[key]),
  );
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
                    onChange={(event) => {
                      const kind = event.target.value as AlertRule['kind'];
                      updateRule(index, {
                        kind,
                        threshold:
                          kind === 'lowDiskSpace'
                            ? 5 * 1024 ** 3
                            : rule.kind === 'lowDiskSpace'
                              ? kind === 'queueBacklog'
                                ? 100
                                : 5
                              : rule.threshold,
                      });
                    }}
                  >
                    {Object.entries(ALERT_KINDS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {(
                  [
                    'threshold',
                    ...(rule.kind === 'queueBacklog' || rule.kind === 'lowDiskSpace' ? [] : ['windowMinutes']),
                    'cooldownMinutes',
                  ] as ('threshold' | 'windowMinutes' | 'cooldownMinutes')[]
                ).map((key) => (
                  <label key={key} className="space-y-1 text-xs text-muted-foreground">
                    {
                      {
                        threshold: rule.kind === 'lowDiskSpace' ? 'Free space below' : 'Threshold',
                        windowMinutes: 'Window (minutes)',
                        cooldownMinutes: 'Cooldown (minutes)',
                      }[key]
                    }
                    <Input
                      className="text-foreground"
                      type="number"
                      required
                      min={
                        key === 'threshold' && rule.kind === 'lowDiskSpace' ? 1 / (diskUnits[rule.id] ?? 1024 ** 3) : 1
                      }
                      max={key === 'threshold' ? Number.MAX_SAFE_INTEGER : 10080}
                      step={key === 'threshold' && rule.kind === 'lowDiskSpace' ? 'any' : 1}
                      value={
                        key === 'threshold' && rule.kind === 'lowDiskSpace'
                          ? rule.threshold / (diskUnits[rule.id] ?? 1024 ** 3)
                          : rule[key]
                      }
                      onChange={(event) =>
                        updateRule(index, {
                          [key]:
                            key === 'threshold' && rule.kind === 'lowDiskSpace'
                              ? Math.round(Number(event.target.value) * (diskUnits[rule.id] ?? 1024 ** 3))
                              : Number(event.target.value),
                        })
                      }
                    />
                    {key === 'threshold' && rule.kind === 'lowDiskSpace' && (
                      <select
                        aria-label="Capacity unit"
                        className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-foreground"
                        value={diskUnits[rule.id] ?? 1024 ** 3}
                        onChange={(event) => setDiskUnits({ ...diskUnits, [rule.id]: Number(event.target.value) })}
                      >
                        <option value={1}>Bytes</option>
                        <option value={1024 ** 2}>MiB</option>
                        <option value={1024 ** 3}>GiB</option>
                      </select>
                    )}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {rule.kind === 'lowDiskSpace'
                  ? `Triggers when available mail storage falls below ${rule.threshold.toLocaleString()} bytes. The window does not apply to this live measurement.`
                  : rule.kind === 'queueBacklog'
                    ? 'Checks the current queue size and triggers at or above threshold. The window does not apply to this live measurement.'
                    : 'Counts matching events within the selected window and triggers at or above threshold.'}{' '}
                Cooldown limits repeated alerts.
              </p>
            </section>
          ))}
          {!draft.alertRules.length && <p className="py-6 text-sm text-muted-foreground">No alert rules configured.</p>}
          <label className="block max-w-sm space-y-2 text-sm">
            New rule template
            <select
              className="h-10 w-full rounded-md border bg-background px-3"
              value={preset}
              onChange={(event) => setPreset(event.target.value as AlertRule['kind'])}
            >
              {Object.entries(ALERT_KINDS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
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
                    name: ALERT_KINDS[preset],
                    kind: preset,
                    threshold: preset === 'lowDiskSpace' ? 5 * 1024 ** 3 : preset === 'queueBacklog' ? 100 : 5,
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
      {dirty && (
        <section className="border-t pt-4" aria-label="Changes to save">
          <h2 className="text-sm font-medium">Changes to save</h2>
          <ul className="mt-2 list-inside list-disc text-xs text-muted-foreground">
            {changedFields
              .filter((field) => field !== 'alertRules')
              .map((field) => (
                <li key={field}>
                  {field === 'archiveEnabled'
                    ? `Archive capture: ${initial.archiveEnabled ? 'enabled' : 'disabled'} → ${draft.archiveEnabled ? 'enabled' : 'disabled'}`
                    : `${field.replace('Days', '')} retention: ${initial[field]} → ${draft[field]} days`}
                </li>
              ))}
            {ruleChanges(initial.alertRules, draft.alertRules).map((change, index) => (
              <li key={`rule-${index}`}>{change}</li>
            ))}
          </ul>
        </section>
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
      <UnsavedChangesDialog blocker={guard.blocker} />
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t bg-background/95 py-4 backdrop-blur">
        {dirty && <span className="mr-auto text-xs text-muted-foreground">Unsaved changes</span>}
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
