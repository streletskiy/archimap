<script>
  import * as Select from '$lib/components/ui/select';
  import { cn } from '$lib/utils/ui.js';

  let {
    value = $bindable(null),
    items = [],
    size = 'default',
    placeholder = '',
    className = '',
    contentClassName = '',
    itemClassName = '',
    disabled = false,
    onchange = undefined,
    ...rest
  } = $props();
  const normalizedItems = $derived(items.map((item) => ({
    ...item,
    key: serializeValue(item.value)
  })));
  let selectItems = $derived(normalizedItems.map((item) => ({
    value: item.key,
    label: item.label,
    disabled: item.disabled
  })));
  const selectedKey = $derived(serializeValue(value));
  let selectedItem = $derived(normalizedItems.find((item) => item.key === selectedKey) || null);

  function serializeValue(nextValue) {
    return nextValue === null || nextValue === undefined ? '' : JSON.stringify(nextValue);
  }

  function handleValueChange(nextKey = '') {
    const key = String(nextKey || '');
    const match = normalizedItems.find((item) => item.key === key);
    const nextValue = match ? match.value : null;
    if (serializeValue(nextValue) !== serializeValue(value)) {
      value = nextValue;
    }
    const detail = {
      value: nextValue,
      item: match || null
    };
    onchange?.({ detail });
  }
</script>

<Select.Root
  type="single"
  value={selectedKey}
  items={selectItems}
  onValueChange={handleValueChange}
  {disabled}
  {...rest}
>
  <Select.Trigger
    size={size === 'xs' ? 'sm' : 'default'}
    class={cn(className)}
    title={selectedItem ? selectedItem.label : placeholder}
  >
    <span class="ui-select-trigger-value">
      {selectedItem ? selectedItem.label : placeholder}
    </span>
  </Select.Trigger>
  <Select.Content class={cn(contentClassName)}>
    {#each normalizedItems as item (item.key)}
      <Select.Item
        value={item.key}
        label={item.label}
        disabled={item.disabled}
        class={cn(itemClassName)}
      />
    {/each}
  </Select.Content>
</Select.Root>
