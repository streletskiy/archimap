<script>
  import { TableRow as PrimitiveTableRow } from '$lib/components/ui/table';
  import { cn } from '$lib/utils/ui.js';

  let { className = '', onclick = undefined, children, ...rest } = $props();

  function handleKey(event) {
    if (event.target !== event.currentTarget || event.repeat) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.currentTarget.click();
    }
  }
</script>

<PrimitiveTableRow class={cn(className)} {onclick} tabindex={onclick ? 0 : undefined} onkeydown={onclick ? handleKey : undefined} {...rest}>
  {@render children?.()}
</PrimitiveTableRow>
