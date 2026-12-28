<script>
  import { TableBody as PrimitiveTableBody } from '$lib/components/ui/table';
  import { cn } from '$lib/utils/ui.js';

  let { className = '', children, ...rest } = $props();
</script>

<PrimitiveTableBody class={cn(className)} {...rest}>
  {@render children?.()}
</PrimitiveTableBody>
