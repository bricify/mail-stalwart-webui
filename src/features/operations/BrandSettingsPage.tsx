// SPDX-License-Identifier: AGPL-3.0-only

import { useOperationsAccess } from './access';
import { brandChangeSummary } from './archiveTools';

import { useState } from 'react';
import { useUnsavedChangesGuard } from '@/components/forms/useUnsavedChangesGuard';
import { UnsavedChangesDialog } from '@/components/forms/UnsavedChangesDialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { brandingKeys } from '@/data/keys';
import { clearBrandingCache } from '@/services/branding';
import { derivePalette } from '@/lib/brandPalette';
import { errorMessage } from '@/lib/jmapErrors';
import { getOperationsBrand, saveOperationsBrand, type OperationsBrand } from './api';
import { readBrandImage, validateBrand } from './model';
import { AccessDenied, QueryState, WorkspaceHeader } from './shared';

export function BrandSettingsPage() {
  const access = useOperationsAccess();
  const query = useQuery({
    queryKey: ['operations', access.identity, 'branding-config'],
    enabled: access.permitted,
    queryFn: ({ signal }) => getOperationsBrand(signal),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  if (!access.permitted) return <AccessDenied />;
  return (
    <div className="space-y-5 py-4">
      <WorkspaceHeader
        title="Branding"
        description="Set the identity shown on sign-in pages, administration and supported system emails."
      />
      <QueryState loading={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && <BrandForm key={query.dataUpdatedAt} initial={query.data} />}
    </div>
  );
}
function BrandForm({ initial }: { initial: OperationsBrand }) {
  const access = useOperationsAccess();
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => ({ ...initial }));
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const [validation, setValidation] = useState('');
  const [reading, setReading] = useState(false);
  const save = useMutation({
    mutationFn: saveOperationsBrand,
    onSuccess: async (data) => {
      clearBrandingCache();
      client.setQueryData(['operations', access.identity, 'branding-config'], data);
      await client.invalidateQueries({ queryKey: brandingKeys.all });
    },
  });
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const guard = useUnsavedChangesGuard(dirty && !save.isSuccess);
  const logo = mode === 'dark' ? (draft.logoDark ?? draft.logo) : draft.logo;
  const palette = derivePalette(draft.accentColor, draft.accentColorDark);
  function update<K extends keyof OperationsBrand>(key: K, value: OperationsBrand[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    save.reset();
  }
  async function upload(key: 'logo' | 'logoDark' | 'icon', file: File | undefined) {
    if (!file) return;
    setReading(true);
    setValidation('');
    try {
      update(key, await readBrandImage(file));
    } catch (error) {
      setValidation(errorMessage(error));
    } finally {
      setReading(false);
    }
  }
  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        const error = validateBrand(draft);
        setValidation(error ?? '');
        if (!error) save.mutate({ ...draft, displayName: draft.displayName.trim() });
      }}
    >
      {!access.canBrand && (
        <p role="status" className="text-sm text-muted-foreground">
          Read-only. Branding update permission is required to save changes.
        </p>
      )}
      <div className="grid items-start gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.8fr)]">
        <fieldset className="min-w-0 space-y-6" disabled={!access.canBrand || save.isPending || reading}>
          <legend className="sr-only">Brand identity</legend>
          <label className="block space-y-2 text-sm font-medium">
            Display name
            <Input
              value={draft.displayName}
              onChange={(event) => update('displayName', event.target.value)}
              maxLength={64}
              required
            />
            <span className="block text-xs font-normal text-muted-foreground">
              Shown in the header, page title and supported system messages.
            </span>
          </label>
          <div className="space-y-4">
            <h2 className="section-title">Images</h2>
            <p className="text-xs text-muted-foreground">
              PNG, JPEG or WebP, up to 256 KB and 4,096 pixels per side. Images are served from this server.
            </p>
            {(
              [
                ['logo', 'Logo'],
                ['logoDark', 'Dark-mode logo'],
                ['icon', 'Browser icon'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="flex flex-wrap items-center gap-3 border-b pb-4">
                <label className="min-w-44 flex-1 space-y-2 text-sm">
                  <span className="font-medium">{label}</span>
                  <input
                    className="block w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2 file:text-foreground"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      void upload(key, file);
                    }}
                  />
                </label>
                {draft[key] && (
                  <>
                    <img className="h-10 max-w-32 object-contain" src={draft[key]} alt={`${label} preview`} />
                    <Button type="button" size="sm" variant="ghost" onClick={() => update(key, null)}>
                      Remove
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
          <section className="space-y-4">
            <h2 className="section-title">Appearance</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  ['accentColor', 'Accent colour'],
                  ['accentColorDark', 'Dark-mode accent'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="space-y-2 text-sm font-medium">
                  {label}
                  <div className="flex gap-2">
                    <input
                      className="h-10 w-12 shrink-0 cursor-pointer rounded-md border bg-background p-1"
                      type="color"
                      value={draft[key]}
                      onChange={(event) => update(key, event.target.value)}
                      aria-label={`${label} picker`}
                    />
                    <Input
                      aria-label={label}
                      value={draft[key]}
                      onChange={(event) => update(key, event.target.value)}
                      maxLength={7}
                      pattern="#[0-9A-Fa-f]{6}"
                    />
                  </div>
                </label>
              ))}
            </div>
            <label className="block space-y-2 text-sm font-medium">
              Default colour scheme
              <select
                className="block h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={draft.colorScheme}
                onChange={(event) => update('colorScheme', event.target.value as OperationsBrand['colorScheme'])}
              >
                <option value="auto">Follow system</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
          </section>
          <section className="space-y-4">
            <h2 className="section-title">Public text</h2>
            <label className="block space-y-2 text-sm font-medium">
              Footer text
              <Textarea
                value={draft.footerText}
                onChange={(event) => update('footerText', event.target.value)}
                maxLength={4096}
                rows={3}
              />
            </label>
            <label className="block space-y-2 text-sm font-medium">
              Cookie notice
              <Textarea
                value={draft.cookieNotice}
                onChange={(event) => update('cookieNotice', event.target.value)}
                maxLength={4096}
                rows={3}
              />
            </label>
          </section>
        </fieldset>
        <aside className="space-y-3 xl:sticky xl:top-6">
          <div className="flex items-center justify-between">
            <h2 className="section-title">Preview</h2>
            <div className="flex gap-1">
              <Button
                type="button"
                variant={mode === 'light' ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={mode === 'light'}
                onClick={() => setMode('light')}
              >
                Light
              </Button>
              <Button
                type="button"
                variant={mode === 'dark' ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={mode === 'dark'}
                onClick={() => setMode('dark')}
              >
                Dark
              </Button>
            </div>
          </div>
          <div className={mode}>
            <div className="space-y-8 rounded-2xl border bg-background px-6 py-8 text-foreground">
              <div className="flex min-h-8 items-center justify-center">
                {logo ? (
                  <img
                    src={logo}
                    alt={draft.displayName || 'Brand logo'}
                    className="max-h-10 max-w-52 object-contain"
                  />
                ) : (
                  <span className="font-display text-xl font-semibold">{draft.displayName || 'Mail'}</span>
                )}
              </div>
              <div className="space-y-4">
                <h3 className="text-center font-display text-xl font-semibold">Sign in</h3>
                <div className="rounded-lg border bg-card p-3 text-sm text-muted-foreground">user@example.com</div>
                <div
                  className="rounded-full px-5 py-3 text-center text-sm font-semibold"
                  style={{
                    backgroundColor: mode === 'dark' ? draft.accentColorDark : draft.accentColor,
                    color: palette?.[mode].primaryText ?? 'var(--primary-foreground)',
                  }}
                >
                  Continue
                </div>
              </div>
              {draft.footerText && (
                <p className="whitespace-pre-wrap break-words text-center text-xs text-muted-foreground">
                  {draft.footerText}
                </p>
              )}
              {draft.cookieNotice && (
                <p className="border-t pt-4 text-xs text-muted-foreground">{draft.cookieNotice}</p>
              )}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Preview only. Save changes to apply the brand to public pages and system email templates.
          </p>
        </aside>
      </div>
      {dirty && (
        <section aria-label="Brand changes to save" className="border-t pt-4">
          <h2 className="text-sm font-medium">Changes to save</h2>
          <ul className="mt-2 list-inside list-disc space-y-1 break-words text-xs text-muted-foreground">
            {brandChangeSummary(initial, draft).map((change, index) => (
              <li key={index}>{change}</li>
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
          Brand saved and refreshed.
        </p>
      )}
      <UnsavedChangesDialog blocker={guard.blocker} />
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t bg-background/95 py-4 backdrop-blur">
        {dirty && <span className="mr-auto text-xs text-muted-foreground">Unsaved changes</span>}
        <Button type="submit" disabled={!access.canBrand || !dirty || save.isPending || reading}>
          {save.isPending ? 'Saving…' : reading ? 'Reading image…' : 'Save brand'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={!dirty || save.isPending || reading}
          onClick={() => {
            setDraft({ ...initial });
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
