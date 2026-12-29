<script>
  import { onMount, untrack } from 'svelte';
  import { UiButton, UiInput, UiSelect, UiSwitch, UiTextarea } from '$lib/components/base';
  import CloseIcon from '$lib/components/icons/CloseIcon.svelte';
  import TrashIcon from '$lib/components/icons/TrashIcon.svelte';
  import { t } from '$lib/i18n/index';
  import {
    changedPhoto,
    createCollectionDraft,
    deleteCollectionItem,
    pendingPhotoChanges,
    saveCollectionItem,
    saveCollectionPhoto
  } from '$lib/services/building-list-editor';
  import { buildingKey } from '$lib/services/building-lists';
  import CollectionPhotos from './CollectionPhotos.svelte';
  import EditionPicker from './EditionPicker.svelte';

  let { target: initialTarget, data, onclose, onsaved } = $props();
  // The parent keys the editor by target. Keep the original version throughout a draft.
  const target = untrack(() => initialTarget);
  const { kind, item } = target;
  const building = target.kind === 'entry' ? target.item ?? target.building : null;
  const entryPhotos = target.kind === 'entry' ? target.item?.photos ?? [] : [];
  const draft = $state(createCollectionDraft(target));
  const revision = $state({ id: item?.id ?? '', version: item?.version ?? 0 });
  let photos = $state(
    entryPhotos.map((photo) => ({ ...photo, url: photo.url + '?size=thumb', savedCaption: photo.caption, removed: false }))
  );
  let savedFields = $state(JSON.stringify(draft));
  let busy = $state(false);
  let error = $state('');
  let heading;
  const fieldsChanged = $derived(JSON.stringify(draft) !== savedFields);
  const dirty = $derived(fieldsChanged || photos.some(changedPhoto));
  const partiallySaved = $derived(revision.version !== (item?.version ?? 0));
  const buildingId = building ? buildingKey(building) : '';
  const occupied = $derived(new Set((building ? data.entries : [])
    .filter((entry) => entry.osmType === building?.osmType && entry.osmId === building?.osmId)
    .map((entry) => entry.listId)));
  const categoryChoices = $derived([
    { value: '', label: $t('collectionEditor.noCategory') },
    ...data.categories.map((category) => ({ value: category.id, label: category.title }))
  ]);
  const categoryNames = $derived(new Map(data.categories.map((category) => [category.id, category.title])));
  const statusChoices = $derived([
    { value: 'participant', label: $t('collectionEditor.participant') },
    { value: 'nominee', label: $t('collectionEditor.nominee') },
    { value: 'winner', label: $t('collectionEditor.winner') }
  ]);
  const canDelete = $derived(kind !== 'category' || !data.lists.some((list) => list.categoryId === revision.id));
  const duplicate = $derived(!revision.id && occupied.has(draft.listId));
  const valid = $derived(kind === 'entry'
    ? Boolean(building && draft.listId && !duplicate)
    : Boolean(draft.title.trim()));
  const selectedList = $derived(data.lists.find((list) => list.id === draft.listId));
  const canSubmit = $derived(valid && !busy && (!revision.id || dirty || partiallySaved));
  const deleteLabel = $derived($t(`collectionEditor.remove.${kind}`));

  onMount(() => heading.focus());

  export function canClose() {
    return !busy && (!dirty || window.confirm($t('collectionEditor.discard')));
  }

  export function close() {
    if (!canClose()) return;
    if (partiallySaved) void onsaved(kind, revision.id, false);
    else onclose();
  }

  function guardUnload(event) {
    if (busy || dirty) event.preventDefault();
  }

  function failureMessage(cause) {
    if (cause instanceof TypeError) return $t('errors.network');
    return cause instanceof Error ? cause.message : $t('mapPage.saveFailed');
  }

  async function save(event) {
    event.preventDefault();
    if (!canSubmit) return;
    busy = true;
    error = '';
    let activeFile = '';
    try {
      if (!revision.id || fieldsChanged) {
        Object.assign(revision, await saveCollectionItem(target, draft, revision));
        savedFields = JSON.stringify(draft);
      }
      // Only clear completed changes so a failed upload keeps the original photo and can be retried.
      for (const { photo, replaceId } of pendingPhotoChanges(photos)) {
        activeFile = photo.file?.name ?? '';
        const result = await saveCollectionPhoto(revision, photo, replaceId);
        revision.version = result.version;
        if (replaceId) photos = photos.filter((other) => other.id !== replaceId);
        if (photo.removed) {
          photos = photos.filter((other) => other !== photo);
        } else {
          photo.id = result.photoId ?? photo.id;
          photo.file = undefined;
          photo.savedCaption = photo.caption;
        }
      }
      activeFile = '';
      await onsaved(kind, revision.id, false);
    } catch (cause) {
      const reason = failureMessage(cause);
      error = activeFile ? $t('collectionEditor.fileError', { name: activeFile, reason }) : reason;
    } finally {
      busy = false;
    }
  }

  async function remove() {
    if (!revision.id || busy || !canDelete) return;
    const message = $t(`collectionEditor.confirm.${kind}`, {
      title: item?.title || building?.buildingName || buildingId,
      count: data.entries.filter((entry) => entry.listId === revision.id).length
    });
    if (!window.confirm(message)) return;
    busy = true;
    error = '';
    try {
      await deleteCollectionItem(kind, revision, kind === 'list' ? item?.contentRevision : undefined);
      await onsaved(kind, revision.id, true);
    } catch (cause) {
      error = failureMessage(cause);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onbeforeunload={guardUnload} />

<form class="grid min-w-0 gap-3 text-sm ui-text-body" onsubmit={save} aria-busy={busy}>
  <div class="flex items-center justify-between gap-2">
    <h2 tabindex="-1" bind:this={heading} class="text-lg font-bold ui-text-strong outline-none">
      {$t(`collectionEditor.${revision.id ? 'edit' : 'create'}.${kind}`)}
    </h2>
    <UiButton size="close" variant="secondary" aria-label={$t('common.close')} onclick={close} disabled={busy}>
      <CloseIcon class="ui-close-icon" />
    </UiButton>
  </div>

  {#if kind === 'entry'}
    <div class="grid min-w-0 gap-0.5 rounded-xl ui-surface-soft px-3 py-2">
      {#if building?.buildingName}
        <strong class="ui-text-strong [overflow-wrap:anywhere]">{building.buildingName}</strong>
      {/if}
      <span class="text-xs ui-text-muted">{buildingId}</span>
    </div>
    <div class="grid min-w-0 gap-1">
      <span class="ui-label">{$t('collectionEditor.list')}</span>
      <EditionPicker bind:value={draft.listId} lists={data.lists} {categoryNames}
        occupied={revision.id ? new Set() : occupied} disabled={busy || Boolean(revision.id)} />
    </div>
    {#if !revision.id && data.lists.every(list => occupied.has(list.id))}
      <p class="ui-text-warning" role="status">{$t('collectionEditor.noLists')}</p>
    {:else if duplicate}
      <p class="ui-text-warning" role="status">{$t('collectionEditor.alreadyAdded')}</p>
    {/if}
  {/if}

  <label class="grid min-w-0 gap-1">
    <span class="ui-label">{kind === 'entry' ? $t('collectionEditor.entryTitle') : $t('collectionEditor.title')}</span>
    <UiInput
      bind:value={draft.title}
      required={kind !== 'entry'}
      maxlength={180}
      disabled={busy}
      placeholder={kind === 'entry' ? building?.buildingName || buildingId : $t(`collectionEditor.example.${kind}`)}
    />
  </label>

  {#if kind === 'list'}
    <label class="grid min-w-0 gap-1">
      <span class="ui-label">{$t('collectionEditor.category')}</span>
      <UiSelect
        bind:value={draft.categoryId}
        items={categoryChoices}
        disabled={busy}
        contentClassName="ui-floating-layer-building-modal max-w-[90vw] [overflow-wrap:anywhere]"
      />
    </label>
    <div class="grid min-w-0 grid-cols-2 gap-3">
      <label class="grid min-w-0 gap-1">
        <span class="ui-label">{$t('collectionEditor.edition')}</span>
        <UiInput bind:value={draft.edition} maxlength={48} disabled={busy} placeholder={$t('collectionEditor.example.edition')} />
      </label>
      <label class="grid min-w-0 gap-1">
        <span class="ui-label">{$t('collectionEditor.period')}</span>
        <UiInput bind:value={draft.period} maxlength={64} disabled={busy} placeholder={$t('collectionEditor.example.period')} />
      </label>
    </div>
    <p class="text-xs ui-text-muted">{$t('collectionEditor.editionHint')}</p>
  {:else if kind === 'entry'}
    <div class="grid min-w-0 grid-cols-[minmax(0,1fr)_6rem] gap-3">
      <label class="grid min-w-0 gap-1">
        <span class="ui-label">{$t('collectionEditor.status')}</span>
        <UiSelect
          bind:value={draft.status}
          items={statusChoices}
          disabled={busy}
          contentClassName="ui-floating-layer-building-modal"
        />
      </label>
      <label class="grid min-w-0 gap-1">
        <span class="ui-label">{$t('collectionEditor.rank')}</span>
        <UiInput type="number" min="1" max="9999" step="1" inputmode="numeric" bind:value={draft.rank} placeholder="—" disabled={busy} />
      </label>
    </div>
    <label class="grid min-w-0 gap-1">
      <span class="ui-label">{$t('collectionEditor.nomination')}</span>
      <UiInput bind:value={draft.nomination} maxlength={180} disabled={busy} placeholder={$t('collectionEditor.example.nomination')} />
    </label>
  {/if}

  <label class="grid min-w-0 gap-1">
    <span class="ui-label">{$t('collectionEditor.description')}</span>
    <UiTextarea bind:value={draft.description} rows={3} maxlength={5000} disabled={busy} />
  </label>

  {#if kind === 'entry'}
    <CollectionPhotos bind:photos {busy} />
    {#if selectedList?.published}
      <p class="text-xs ui-text-muted">{$t('collectionEditor.live')}</p>
    {/if}
  {:else if kind === 'list'}
    <label class="flex items-center justify-between gap-2 rounded-xl ui-surface-soft p-3">
      <span class="grid gap-1">
        <span class="ui-label">{$t('collectionEditor.published')}</span>
        <span class="text-xs ui-text-muted">
          {draft.published ? $t('collectionEditor.public') : $t('collectionEditor.private')}
        </span>
      </span>
      <UiSwitch bind:checked={draft.published} disabled={busy} aria-label={$t('collectionEditor.published')} />
    </label>
  {:else if revision.id && !canDelete}
    <p class="text-xs ui-text-muted">{$t('errors.codes.ERR_LIST_NONEMPTY')}</p>
  {/if}

  <footer class="sticky bottom-0 z-10 grid min-w-0 gap-2 border-t ui-border ui-surface-base py-3">
    {#if error}
      <div role="alert" class="grid gap-1 rounded-xl ui-surface-danger-soft px-3 py-2 ui-text-danger [overflow-wrap:anywhere]">
        {#if partiallySaved && dirty}<strong>{$t('collectionEditor.partial')}</strong>{/if}
        <span>{error}</span>
      </div>
    {/if}
    <div class="flex flex-wrap items-center justify-end gap-2">
      {#if revision.id && canDelete}
        <UiButton variant="ghost" className="mr-auto ui-text-danger" size="icon" disabled={busy} aria-label={deleteLabel} title={deleteLabel} onclick={remove}>
          <TrashIcon size={18} />
        </UiButton>
      {/if}
      <UiButton variant="secondary" disabled={busy} onclick={close}>{$t('common.cancel')}</UiButton>
      <UiButton type="submit" disabled={!canSubmit}>{busy ? $t('mapPage.saving') : $t('common.save')}</UiButton>
    </div>
  </footer>
</form>
