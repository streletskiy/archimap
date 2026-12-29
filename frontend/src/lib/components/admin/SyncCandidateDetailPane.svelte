<script>
  import { tick } from 'svelte';

  import { UiButton, UiScrollArea } from '$lib/components/base';
  import { EditsIdentityCell } from '$lib/components/edits';
  import { t } from '$lib/i18n/index';
  import { formatUiDate, getSyncBadgeMeta } from '$lib/utils/edit-ui';
  import CloseIcon from '$lib/components/icons/CloseIcon.svelte';

  let {
    open = false,
    selectedCandidate = null,
    selectedCandidateDetail = null,
    detailBusy = false,
    isMasterAdmin = false,
    onClose = () => {},
    onRefresh = () => {},
    onSync = () => {}
  } = $props();

  let modalEl = $state(null);
  let hadOpenState = $state(false);
  let detailCandidate = $derived(selectedCandidateDetail &&
    (selectedCandidateDetail.syncStatus || selectedCandidateDetail.syncReadOnly || selectedCandidateDetail.liveElement || selectedCandidateDetail.currentContourTags)
      ? selectedCandidateDetail
      : selectedCandidate);
  let candidateAddress = $derived(getCandidateAddress(detailCandidate || selectedCandidate));
  const currentTags = $derived(selectedCandidateDetail?.liveElement?.tags || selectedCandidateDetail?.currentContourTags || {});
  const desiredTags = $derived(selectedCandidateDetail?.desiredTags || selectedCandidateDetail?.localState || {});
  const diff = $derived.by(() => {
    const keys = new Set([...Object.keys(currentTags), ...Object.keys(desiredTags)]);
    return [...keys].sort().map((key) => {
      const before = String(currentTags[key] ?? '');
      const after = String(desiredTags[key] ?? '');
      return { key, before, after, changed: before !== after };
    }).sort((a, b) => Number(b.changed) - Number(a.changed));
  });
  const metadata = $derived([
    [$t('admin.osm.detail.sourceUpdatedAt'), selectedCandidateDetail?.sourceOsmUpdatedAt && formatUiDate(selectedCandidateDetail.sourceOsmUpdatedAt)],
    [$t('admin.osm.detail.syncSucceededAt'), selectedCandidateDetail?.syncSucceededAt && formatUiDate(selectedCandidateDetail.syncSucceededAt)],
    [$t('admin.osm.detail.syncChangesetId'), selectedCandidateDetail?.syncChangesetId],
    [$t('admin.osm.detail.syncError'), selectedCandidateDetail?.syncErrorText]
  ].filter(([, value]) => value));

  function isArchivedCandidate(candidate) {
    const normalized = String(candidate?.syncStatus || 'unsynced').trim().toLowerCase();
    return normalized === 'synced' || normalized === 'cleaned' || Boolean(candidate?.syncReadOnly);
  }

  function getCandidateAddress(item) {
    const displayAddress = String(item?.displayAddress || '').trim();
    if (displayAddress) return displayAddress;

    const localAddress = String(item?.localState?.address || '').trim();
    if (localAddress) return localAddress;

    const contourAddress = String(item?.contourState?.address || '').trim();
    if (contourAddress) return contourAddress;
    return '';
  }

  function closeModal() {
    onClose?.();
  }

  function onModalKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
    }
  }

  $effect.pre(() => {
    if (open && !hadOpenState) {
      hadOpenState = true;
      tick().then(() => modalEl?.focus());
    } else if (!open && hadOpenState) {
      hadOpenState = false;
    }
  });
</script>

{#if open}
  {const syncMeta = $derived(getSyncBadgeMeta(detailCandidate?.syncStatus || selectedCandidate?.syncStatus, $t, 'admin.edits'))}
  <div class="osm-detail-modal-backdrop">
    <button
      type="button"
      class="osm-detail-modal-dismiss-layer"
      tabindex="-1"
      aria-label={$t('common.close')}
      onclick={closeModal}
    ></button>

    <div
      class="osm-detail-modal"
      bind:this={modalEl}
      role="dialog"
      aria-modal="true"
      aria-label={$t('admin.osm.detail.title')}
      tabindex="-1"
      onkeydown={onModalKeydown}
    >
      <header class="osm-detail-modal-header">
        <EditsIdentityCell
          idLabel={$t('admin.edits.id')}
          osmType={selectedCandidate?.osmType}
          osmId={selectedCandidate?.osmId}
          address={candidateAddress}
        />
        <span class={`status badge-pill rounded-full px-2.5 py-1 text-xs font-semibold ${syncMeta.cls}`}>
          {syncMeta.text}
        </span>
        <UiButton
          type="button"
          variant="secondary"
          size="close"
          className="self-start"
          aria-label={$t('common.close')}
          onclick={closeModal}
        >
          <CloseIcon class="ui-close-icon" />
        </UiButton>
      </header>

      <UiScrollArea className="min-h-0" contentClassName="grid min-w-0 gap-3 pr-2">
        {#if detailBusy}
          <p class="text-sm ui-text-subtle" role="status">{$t('admin.loading')}</p>
        {:else}
          {#if selectedCandidateDetail?.preflightError}
            <p class="text-sm ui-text-warning" role="alert">{selectedCandidateDetail.preflightError}</p>
          {/if}
          {#if selectedCandidateDetail?.conflict}
            <p class="text-sm ui-text-warning" role="alert">{selectedCandidateDetail.conflict.message}</p>
          {/if}
          {#if isArchivedCandidate(detailCandidate)}
            <p class="text-sm ui-text-body">
              <strong>{$t('admin.osm.archive.readOnly')}</strong> {$t('admin.osm.archive.readOnlyHelp')}
            </p>
          {/if}

          <section>
            <h3 class="mb-2 text-sm font-semibold ui-text-strong">{$t('admin.osm.detail.diff')}</h3>
            {#each diff as line (line.key)}
              <div class={['tag-row', { changed: line.changed }]}>
                <span class="font-semibold select-all">{line.key}</span>
                {#if line.changed}
                  {#if line.before}<del>− {line.before}</del>{/if}
                  {#if line.after}<ins>+ {line.after}</ins>{/if}
                {:else}
                  <span>{line.after}</span>
                {/if}
              </div>
            {:else}
              <p class="text-sm ui-text-muted">{$t('admin.osm.detail.noChanges')}</p>
            {/each}
          </section>

          {#if metadata.length}
            <dl class="text-sm">
              {#each metadata as [label, value]}
                <div class="detail-item">
                  <dt class="ui-text-muted">{label}</dt>
                  <dd class="ui-text-strong">{value}</dd>
                </div>
              {/each}
            </dl>
          {/if}
        {/if}
      </UiScrollArea>

      {#if !detailBusy && isMasterAdmin && !isArchivedCandidate(detailCandidate)}
        <footer class="flex flex-wrap gap-2 border-t ui-border pt-3">
          <UiButton type="button" onclick={() => onSync(selectedCandidate)}>
            {$t('admin.osm.list.syncNow')}
          </UiButton>
          <UiButton type="button" variant="secondary" onclick={onRefresh}>
            {$t('common.refresh')}
          </UiButton>
        </footer>
      {/if}
    </div>
  </div>
{/if}

<style>
  .osm-detail-modal-backdrop {
    --osm-detail-modal-gap: 0.85rem;
    --osm-detail-modal-top-gap: calc(var(--osm-detail-modal-gap) + env(safe-area-inset-top, 0px));
    --osm-detail-modal-bottom-gap: calc(var(--osm-detail-modal-gap) + env(safe-area-inset-bottom, 0px));
    position: fixed;
    inset: 0;
    z-index: 1310;
    display: grid;
    place-items: center;
    padding: var(--osm-detail-modal-top-gap) var(--osm-detail-modal-gap) var(--osm-detail-modal-bottom-gap);
    background: rgba(8, 17, 31, 0.66);
    overscroll-behavior: contain;
  }

  .osm-detail-modal-dismiss-layer {
    position: absolute;
    inset: 0;
    border: 0;
    padding: 0;
    background: transparent;
  }

  .osm-detail-modal {
    position: relative;
    z-index: 1;
    width: min(56rem, calc(100vw - (var(--osm-detail-modal-gap) * 2)));
    max-height: calc(100vh - var(--osm-detail-modal-top-gap) - var(--osm-detail-modal-bottom-gap));
    max-height: calc(100dvh - var(--osm-detail-modal-top-gap) - var(--osm-detail-modal-bottom-gap));
    min-height: 0;
    overflow: hidden;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 0.9rem;
    padding: 1rem;
    border: 1px solid var(--panel-border);
    border-radius: var(--radius-lg);
    background: var(--panel-solid);
    box-shadow: var(--shadow-panel);
  }

  .osm-detail-modal:focus {
    outline: none;
  }

  .osm-detail-modal-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 0.6rem;
    overflow-wrap: anywhere;
  }

  .tag-row,
  .detail-item {
    display: grid;
    grid-template-columns: minmax(0, 35%) minmax(0, 1fr);
    gap: 0.25rem 0.75rem;
    padding-block: 0.5rem;
    overflow-wrap: anywhere;
  }

  .tag-row {
    border-top: 1px solid var(--panel-border);
    font: 0.8125rem/1.5 ui-monospace, monospace;
    color: var(--muted);
    white-space: pre-wrap;
  }

  .tag-row.changed { color: var(--fg-strong); }

  .tag-row del,
  .tag-row ins {
    grid-column: 2;
    justify-self: start;
    padding-inline: 0.3rem;
    text-decoration: none;
    border-radius: 0.25rem;
  }

  .tag-row del { background: #ffe4e6; color: #9f1239; }
  .tag-row ins { background: #dcfce7; color: #166534; }
  :global(html[data-theme='dark']) .tag-row del { background: #4a1524; color: #fecdd3; }
  :global(html[data-theme='dark']) .tag-row ins { background: #0b3b2e; color: #a7f3d0; }

  @media (max-width: 767px) {
    .osm-detail-modal-backdrop { --osm-detail-modal-gap: 0.65rem; }

    .osm-detail-modal {
      padding: 0.9rem;
      width: 100%;
    }

    .osm-detail-modal-header { grid-template-columns: minmax(0, 1fr) auto; }
    .status { grid-area: 2 / 1 / 3 / -1; justify-self: start; }

    .tag-row, .detail-item { grid-template-columns: minmax(0, 1fr); }
    .tag-row del, .tag-row ins { grid-column: 1; }
  }
</style>
