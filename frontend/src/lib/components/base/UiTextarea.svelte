<script>
  import { Textarea as PrimitiveTextarea } from '$lib/components/ui/textarea';
  import { cn } from '$lib/utils/ui.js';

  let {
    value = $bindable(''),
    className = '',
    oninput = undefined,
    onchange = undefined,
    onfocus = undefined,
    onblur = undefined,
    onkeydown = undefined,
    onkeyup = undefined,
    ...rest
  } = $props();
</script>

<PrimitiveTextarea
  bind:value
  {oninput}
  {onchange}
  {onfocus}
  {onblur}
  {onkeydown}
  {onkeyup}
  class={cn(className)}
  {...rest}
/>
