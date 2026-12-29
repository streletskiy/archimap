<script>
  import { t } from '$lib/i18n/index';
  import { UiCheckbox, UiInput } from '$lib/components/base';

  let { controller = null, formId = 'admin-data-region-form', regionDraft = null } = $props();
</script>

<form id={formId} class="min-w-0 space-y-3 px-1 pb-1" onsubmit={controller.saveDataRegion}>
  {#if $regionDraft.id}
    <p class="text-sm ui-text-muted">{$t('admin.data.form.description')}</p>
  {/if}

  <div class="space-y-3 min-w-0">
    <div class="flex flex-wrap items-center gap-3 min-w-0">
      <label class="grid min-w-0 flex-[1.45_1_15rem] gap-1.5 text-sm ui-text-body">
        <span class="text-sm font-semibold ui-text-body">{$t('admin.data.form.regionName')}</span>
        <UiInput
          className="min-w-0 flex-1"
          value={$regionDraft.name}
          oninput={(event) => controller.patchRegionDraft({ name: event.currentTarget.value })}
          placeholder={$t('admin.data.form.regionNamePlaceholder')}
        />
      </label>
      <label class="grid min-w-0 flex-[1.1_1_13rem] gap-1.5 text-sm ui-text-body">
        <span class="text-sm font-semibold ui-text-body">{$t('admin.data.form.slug')}</span>
        <UiInput
          className="min-w-0 flex-1"
          value={$regionDraft.slug}
          oninput={(event) => controller.patchRegionDraft({ slug: event.currentTarget.value })}
          placeholder={$t('admin.data.form.slugPlaceholder')}
        />
      </label>
    </div>

    <div class="border-t ui-border pt-3">
      <p class="text-xs font-semibold uppercase tracking-wide ui-text-muted">{$t('admin.data.form.selectedExtract')}</p>
      {#if $regionDraft.extractId && $regionDraft.extractSource}
        {#if $regionDraft.extractLabel && $regionDraft.extractLabel !== $regionDraft.name}
          <p class="mt-2 break-words text-sm font-medium ui-text-strong">{$regionDraft.extractLabel}</p>
        {/if}
        <p class="mt-1 text-xs ui-text-subtle break-all">{$regionDraft.extractSource} · {$regionDraft.extractId}</p>
      {:else}
        <p class="mt-2 text-sm ui-text-subtle">{$t('admin.data.form.selectedExtractEmpty')}</p>
      {/if}
    </div>

    <details class="border-t ui-border pt-3">
      <summary class="cursor-pointer text-sm font-semibold ui-text-strong">
        {$t('admin.data.form.advancedTitle')}
      </summary>

      <div class="mt-3 space-y-3">
        {#if $regionDraft.extractResolutionStatus !== 'resolved' && $regionDraft.extractResolutionError}
          <p class="text-xs ui-text-danger break-words">{$regionDraft.extractResolutionError}</p>
        {/if}

        <div class="grid gap-3 md:grid-cols-2">
          <label class="space-y-1 text-sm ui-text-body">
            <span>{$t('admin.data.form.sourceLayer')}</span>
            <UiInput
              value={$regionDraft.sourceLayer}
              oninput={(event) => controller.patchRegionDraft({ sourceLayer: event.currentTarget.value })}
              placeholder={$t('admin.data.form.sourceLayerPlaceholder')}
            />
          </label>
          <label class="space-y-1 text-sm ui-text-body">
            <span>{$t('admin.data.form.autoSyncIntervalHours')}</span>
            <UiInput
              type="number"
              min="0"
              max="8760"
              value={$regionDraft.autoSyncIntervalHours}
              oninput={(event) => controller.patchRegionDraft({ autoSyncIntervalHours: Number(event.currentTarget.value || 0) })}
            />
          </label>
          <label class="space-y-1 text-sm ui-text-body">
            <span>{$t('admin.data.form.pmtilesMinZoom')}</span>
            <UiInput
              type="number"
              min="0"
              max="22"
              value={$regionDraft.pmtilesMinZoom}
              oninput={(event) => controller.patchRegionDraft({ pmtilesMinZoom: Number(event.currentTarget.value || 0) })}
            />
          </label>
          <label class="space-y-1 text-sm ui-text-body">
            <span>{$t('admin.data.form.pmtilesMaxZoom')}</span>
            <UiInput
              type="number"
              min="0"
              max="22"
              value={$regionDraft.pmtilesMaxZoom}
              oninput={(event) => controller.patchRegionDraft({ pmtilesMaxZoom: Number(event.currentTarget.value || 0) })}
            />
          </label>
        </div>

        <div class="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          <label class="flex items-center gap-2 text-sm ui-text-body"
            ><UiCheckbox
              checked={$regionDraft.enabled}
              onchange={(event) => controller.patchRegionDraft({ enabled: event.detail.checked })}
            />
            {$t('admin.data.form.enabled')}</label
          >
          <label class="flex items-center gap-2 text-sm ui-text-body"
            ><UiCheckbox
              checked={$regionDraft.autoSyncEnabled}
              onchange={(event) => controller.patchRegionDraft({ autoSyncEnabled: event.detail.checked })}
            />
            {$t('admin.data.form.autoSyncEnabled')}</label
          >
          <label class="flex items-center gap-2 text-sm ui-text-body"
            ><UiCheckbox
              checked={$regionDraft.autoSyncOnStart}
              onchange={(event) => controller.patchRegionDraft({ autoSyncOnStart: event.detail.checked })}
            />
            {$t('admin.data.form.autoSyncOnStart')}</label
          >
        </div>
      </div>
    </details>
  </div>
</form>
