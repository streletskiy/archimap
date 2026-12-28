<script>
  import { TableCell as PrimitiveTableCell } from '$lib/components/ui/table';
  import { cn } from '$lib/utils/ui.js';

  let { className = '', children, ...rest } = $props();
</script>

<PrimitiveTableCell class={cn(className)} {...rest}>
  {@render children?.()}
</PrimitiveTableCell>
