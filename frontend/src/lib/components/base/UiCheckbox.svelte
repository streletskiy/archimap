<script>
  import { Checkbox as PrimitiveCheckbox } from '$lib/components/ui/checkbox';
  import { cn } from '$lib/utils/ui.js';

  let { checked = $bindable(false), className = '', onchange = undefined, ...rest } = $props();

  function handleCheckedChange(nextChecked) {
    checked = Boolean(nextChecked);
    const detail = { checked };
    onchange?.({ detail });
  }
</script>

<PrimitiveCheckbox
  bind:checked
  onCheckedChange={handleCheckedChange}
  class={cn(className)}
  {...rest}
/>
