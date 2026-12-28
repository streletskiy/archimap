<script>
  import { Card as PrimitiveCard } from '$lib/components/ui/card';
  import { cn } from '$lib/utils/ui.js';

  let { padded = false, className = '', children, ...rest } = $props();
</script>

<PrimitiveCard
  class={cn(
    'ui-card-surface gap-0 py-0',
    padded && 'p-4',
    className
  )}
  {...rest}
>
  {@render children?.()}
</PrimitiveCard>
