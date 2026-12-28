<script>
  let {
    size = 24,
    width = size,
    height = size,
    title = '',
    ...rest
  } = $props();
</script>

<svg
  viewBox="0 0 24 24"
  fill="none"
  {width}
  {height}
  aria-hidden={title ? undefined : 'true'}
  role={title ? 'img' : undefined}
  {...rest}
>
  {#if title}
    <title>{title}</title>
  {/if}
  <path d="M6 6L18 18" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" />
  <path d="M18 6L6 18" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" />
</svg>
