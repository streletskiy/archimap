<script>
  import { onDestroy } from 'svelte';
  import { UiButton, UiInput } from '$lib/components/base';
  import TrashIcon from '$lib/components/icons/TrashIcon.svelte';
  import { t } from '$lib/i18n/index';

  let { photos = $bindable(), busy } = $props();
  const maxCount = 12;
  const maxSize = 20 * 1024 * 1024;
  const previews = new Set();
  const count = $derived(photos.filter((photo) => !photo.removed).length);
  let error = $state('');

  onDestroy(() => previews.forEach((url) => URL.revokeObjectURL(url)));

  function choose(event) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = '';
    error = '';
    if (files.length + count > maxCount) {
      error = $t('errors.codes.ERR_LIST_PHOTO_LIMIT');
      return;
    }
    for (const file of files) {
      if (!file.size || file.size > maxSize) {
        error = $t('collectionEditor.fileError', { name: file.name, reason: $t('errors.codes.ERR_LIST_PHOTO_SIZE') });
        return;
      }
    }
    for (const file of files) {
      const url = URL.createObjectURL(file);
      previews.add(url);
      photos.push({ id: '', url, caption: '', savedCaption: '', file, removed: false });
    }
  }

  function remove(photo) {
    error = '';
    if (photo.file) {
      photos = photos.filter((item) => item !== photo);
      URL.revokeObjectURL(photo.url);
      previews.delete(photo.url);
    } else {
      photo.removed = !photo.removed;
    }
  }
</script>

<section class="grid min-w-0 gap-2 border-t ui-border pt-3">
  <div class="flex items-center justify-between gap-2">
    <h3 class="font-semibold ui-text-strong">{$t('collectionEditor.photos')} <span class="font-normal ui-text-muted">{count} / {maxCount}</span></h3>
    {#if count < maxCount}
      <label class="picker rounded-xl border ui-border ui-surface-soft px-3 py-2 font-semibold ui-text-body">
        <UiInput
          type="file"
          className="sr-only"
          accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/tiff,.tif,.tiff"
          multiple
          disabled={busy}
          onchange={choose}
        />
        {$t('collectionEditor.choose')}
      </label>
    {/if}
  </div>
  <p class="text-xs leading-relaxed ui-text-muted">{$t('collectionEditor.photoHint')}</p>
  {#if error}
    <p role="alert" class="ui-text-danger [overflow-wrap:anywhere]">{error}</p>
  {/if}
  {#each photos as photo, i (photo.url)}
    <div class="flex min-w-0 items-center gap-2">
      <img
        src={photo.url}
        alt={photo.caption || photo.file?.name || $t('collectionEditor.photo', { number: i + 1 })}
        class={['size-14 shrink-0 rounded-lg object-cover text-xs ui-surface-muted', photo.removed && 'opacity-40']}
        loading="lazy"
      />
      {#if photo.removed}
        <p class="flex-1 text-xs ui-text-muted">{$t('collectionEditor.pendingDelete')}</p>
        <UiButton variant="secondary" size="sm" disabled={busy || count >= maxCount} onclick={() => remove(photo)}>
          {$t('collectionEditor.undo')}
        </UiButton>
      {:else}
        <div class="grid min-w-0 flex-1 gap-1">
          {#if photo.file}
            <p class="truncate text-xs ui-text-muted" title={photo.file.name}>{photo.file.name}</p>
          {/if}
          <UiInput
            bind:value={photo.caption}
            aria-label={$t('collectionEditor.photoCaption', { number: i + 1 })}
            placeholder={$t('collectionEditor.caption')}
            maxlength={320}
            disabled={busy}
          />
        </div>
        <UiButton
          variant="ghost"
          size="square-sm"
          aria-label={$t('collectionEditor.removePhoto', { number: i + 1 })}
          title={$t('collectionEditor.removePhoto', { number: i + 1 })}
          disabled={busy}
          onclick={() => remove(photo)}
        >
          <TrashIcon size={17} />
        </UiButton>
      {/if}
    </div>
  {/each}
</section>

<style>
  .picker {
    position: relative;
    cursor: pointer;
  }

  .picker:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
