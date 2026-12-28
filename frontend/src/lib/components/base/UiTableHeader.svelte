<script>
  import { TableHeader as PrimitiveTableHeader } from '$lib/components/ui/table';
  import { cn } from '$lib/utils/ui.js';

  let { className = '', children, ...rest } = $props();
</script>

<PrimitiveTableHeader class={cn(className)} {...rest}>
  {@render children?.()}
</PrimitiveTableHeader>
