<script>
  import { UiButton, UiCard } from '$lib/components/base';
  import CloseIcon from '$lib/components/icons/CloseIcon.svelte';
  import { t } from '$lib/i18n/index';
  import AuthVisualPane from '$lib/components/shell/AuthVisualPane.svelte';
  import { cn } from '$lib/utils/ui.js';

  let {
    imageUrl,
    title = '',
    subtitle = '',
    className = '',
    bodyClassName = '',
    onclose = undefined,
    children
  } = $props();
</script>

<UiCard
  className={cn(
    'relative overflow-hidden border-0 p-0 shadow-[0_28px_60px_rgba(8,17,31,0.24)]',
    className
  )}
>
  {#if onclose}
    <UiButton
      type="button"
      variant="secondary"
      size="close"
      className="absolute right-3.5 top-3.5 z-[2]"
      onclick={() => onclose?.()}
      aria-label={$t('common.close')}
    >
      <CloseIcon class="ui-close-icon" />
    </UiButton>
  {/if}

  <div class="grid p-0 md:grid-cols-[1.1fr_1fr]">
    <div class={cn('min-w-0 p-6 md:p-9', bodyClassName)}>
      <div class="auth-card-copy">
        <h2 id="auth-modal-title">{title}</h2>
        {#if subtitle}
          <p>{subtitle}</p>
        {/if}
      </div>
      {@render children?.()}
    </div>
    <AuthVisualPane {imageUrl} />
  </div>
</UiCard>

<style>
  .auth-card-copy {
    display: grid;
    gap: 0.45rem;
    margin-bottom: 1.4rem;
  }

  .auth-card-copy h2 {
    margin: 0;
    font-size: clamp(1.45rem, 2.6vw, 1.8rem);
    font-weight: 700;
    letter-spacing: -0.025em;
    line-height: 1.05;
    color: var(--fg-strong);
  }

  .auth-card-copy > p:last-child {
    margin: 0;
    max-width: 32rem;
    color: var(--muted-strong);
    font-size: 0.95rem;
    line-height: 1.5;
  }
  @media (max-width: 767px) {
    .auth-card-copy h2 {
      padding-inline-end: 2.5rem;
      overflow-wrap: anywhere;
    }
  }
</style>
