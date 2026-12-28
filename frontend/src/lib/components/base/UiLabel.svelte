<script>
  import { Label as PrimitiveLabel } from '$lib/components/ui/label';
  import { cn } from '$lib/utils/ui.js';

  let { className = '', children, ...rest } = $props();
</script>

<PrimitiveLabel class={cn(className)} {...rest}>
  {@render children?.()}
</PrimitiveLabel>
