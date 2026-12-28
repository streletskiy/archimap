<script>
  import { UiCard } from '$lib/components/base';

  let {
    eyebrow = '',
    title = '',
    description = '',
    pageClass = '',
    shellClass = '',
    meta,
    actions,
    children
  } = $props();

  let rootClassName = $derived(['portal-page', pageClass].filter(Boolean).join(' '));
  let shellClassName = $derived(['portal-shell', shellClass].filter(Boolean).join(' '));
</script>

<main class={rootClassName}>
  <UiCard className={shellClassName}>
    <header class="portal-hero">
      <div class="portal-hero-main">
        {#if eyebrow}
          <p class="ui-kicker">{eyebrow}</p>
        {/if}
        <h1>{title}</h1>
        {#if description}
          <p>{description}</p>
        {/if}
      </div>

      {#if meta}
        <div class="portal-hero-meta">
          {@render meta?.()}
        </div>
      {/if}

      {#if actions}
        <div class="portal-hero-actions">
          {@render actions?.()}
        </div>
      {/if}
    </header>

    <div class="portal-body">
      {@render children?.()}
    </div>
  </UiCard>
</main>
