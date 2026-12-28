<script>
  import { Input as PrimitiveInput } from '$lib/components/ui/input';
  import { cn } from '$lib/utils/ui.js';

  let {
    value = $bindable(''),
    size = 'default',
    className = '',
    oninput = undefined,
    onchange = undefined,
    onfocus = undefined,
    onblur = undefined,
    onkeydown = undefined,
    onkeyup = undefined,
    ...rest
  } = $props();
  let inputRef = $state(null);

  export function focus() {
    inputRef?.focus();
  }

  export function blur() {
    inputRef?.blur();
  }

  export function select() {
    inputRef?.select?.();
  }
</script>

<PrimitiveInput
  bind:ref={inputRef}
  bind:value
  {oninput}
  {onchange}
  {onfocus}
  {onblur}
  {onkeydown}
  {onkeyup}
  class={cn(size === 'xs' && 'ui-input--xs', className)}
  {...rest}
/>
