<script>
  import { TableHead as PrimitiveTableHead } from '$lib/components/ui/table';
  import { cn } from '$lib/utils/ui.js';

  let { className = '', children, ...rest } = $props();
</script>

<PrimitiveTableHead class={cn(className)} {...rest}>
  {@render children?.()}
</PrimitiveTableHead>
