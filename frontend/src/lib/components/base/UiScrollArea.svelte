<script>
  import { ScrollArea as PrimitiveScrollArea } from '$lib/components/ui/scroll-area';
  import { cn } from '$lib/utils/ui.js';

  let {
    ref = $bindable(null),
    viewportRef = $bindable(null),
    orientation = 'vertical',
    className = '',
    contentClassName = '',
    scrollbarXClassName = '',
    scrollbarYClassName = '',
    children,
    ...rest
  } = $props();
</script>

<PrimitiveScrollArea
  bind:ref
  bind:viewportRef
  {orientation}
  class={cn('relative flex flex-col min-h-0 min-w-0 overflow-hidden rounded-[inherit]', className)}
  scrollbarXClasses={scrollbarXClassName}
  scrollbarYClasses={scrollbarYClassName}
  {...rest}
>
  <div class={cn('min-w-full', contentClassName)}>
    {@render children?.()}
  </div>
</PrimitiveScrollArea>
