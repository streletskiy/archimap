<script>
  import UiSelect from './UiSelect.svelte';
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

{#if items.length > 2}
  <div class="md:hidden">
    <UiSelect {items} {value} onchange={(event) => handleValueChange(event.detail.value)} />
  </div>
{/if}

<Tabs.Root class={items.length > 2 ? 'hidden md:block' : ''} {value} onValueChange={handleValueChange}>
  <Tabs.List class={cn('w-full', className, listClassName)}>
    {#each items as item (item.value)}
      <Tabs.Trigger value={item.value} disabled={item.disabled} class={cn(triggerClassName)}>
        {#if item.icon}
          <item.icon size={16} aria-hidden="true" />
        {/if}
        {item.label}
      </Tabs.Trigger>
    {/each}
  </Tabs.List>
</Tabs.Root>
