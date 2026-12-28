<script>
  import { TableRow as PrimitiveTableRow } from '$lib/components/ui/table';
  import { cn } from '$lib/utils/ui.js';

  let { className = '', onclick = undefined, children, ...rest } = $props();
</script>

<PrimitiveTableRow class={cn(className)} {onclick} {...rest}>
  {@render children?.()}
</PrimitiveTableRow>
