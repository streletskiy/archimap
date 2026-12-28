<script>
  import { RadioGroupItem as PrimitiveRadioGroupItem } from '$lib/components/ui/radio-group';
  import { cn } from '$lib/utils/ui.js';

  let { className = '', ...rest } = $props();
</script>

<PrimitiveRadioGroupItem
  class={cn(className)}
  {...rest}
/>
