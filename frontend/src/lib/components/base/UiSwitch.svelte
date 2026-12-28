<script>
  import { Switch as PrimitiveSwitch } from '$lib/components/ui/switch';
  import { cn } from '$lib/utils/ui.js';

  let { checked = $bindable(false), className = '', onchange = undefined, ...rest } = $props();

  function handleCheckedChange(nextChecked) {
    const detail = { checked: Boolean(nextChecked) };
    checked = detail.checked;
    onchange?.({ detail });
  }
</script>

<PrimitiveSwitch
  bind:checked
  class={cn(className)}
  onCheckedChange={handleCheckedChange}
  {...rest}
/>
