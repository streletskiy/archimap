<script>
  import * as Tabs from '$lib/components/ui/tabs';
  import { cn } from '$lib/utils/ui.js';

  let {
    value = $bindable(''),
    items = [],
    className = '',
    listClassName = '',
    triggerClassName = '',
    onchange = undefined
  } = $props();

  function handleValueChange(next) {
    if (value === next) return;
    value = next;
    onchange?.({ detail: { value: next } });
  }
</script>

<Tabs.Root {value} onValueChange={handleValueChange}>
  <Tabs.List class={cn('w-full', className, listClassName)}>
    {#each items as item (item.value)}
      <Tabs.Trigger value={item.value} disabled={item.disabled} class={cn(triggerClassName)}>
        {item.label}
      </Tabs.Trigger>
    {/each}
  </Tabs.List>
</Tabs.Root>
