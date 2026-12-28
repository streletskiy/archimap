<script>
  import { Table as PrimitiveTable } from '$lib/components/ui/table';
  import { cn } from '$lib/utils/ui.js';

  let {
    className = '',
    containerClassName = '',
    framed = true,
    children,
    ...rest
  } = $props();
</script>

<PrimitiveTable
  containerClass={cn(framed ? 'ui-table-surface' : '', containerClassName)}
  class={cn(className)}
  {...rest}
>
  {@render children?.()}
</PrimitiveTable>
