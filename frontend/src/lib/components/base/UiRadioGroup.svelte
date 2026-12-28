<script>
  import { RadioGroup as PrimitiveRadioGroup } from '$lib/components/ui/radio-group';
  import { cn } from '$lib/utils/ui.js';

  let {
    value = $bindable(''),
    className = '',
    onchange = undefined,
    children,
    ...rest
  } = $props();

  function handleValueChange(nextValue = '') {
    value = String(nextValue || '');
    const detail = { value };
    onchange?.({ detail });
  }
</script>

<PrimitiveRadioGroup
  bind:value
  onValueChange={handleValueChange}
  class={cn('gap-2.5', className)}
  {...rest}
>
  {@render children?.()}
</PrimitiveRadioGroup>
