<script>
  import { cn } from '$lib/utils/ui.js';

  let {
    selected = false,
    type = 'button',
    className = '',
    onclick = undefined,
    children,
    ...rest
  } = $props();
</script>

<button
  {type}
  data-selected={selected ? 'true' : 'false'}
  {onclick}
  class={cn('ui-pressable-card px-3 py-2.5', className)}
  {...rest}
>
  {@render children?.()}
</button>
