<script>
  import { Button as PrimitiveButton } from '$lib/components/ui/button';
  import { cn } from '$lib/utils/ui.js';

  let {
    variant = 'primary',
    size = 'default',
    href = undefined,
    type = 'button',
    className = '',
    onclick = undefined,
    onfocus = undefined,
    onblur = undefined,
    children,
    ...rest
  } = $props();

  const variantMap = {
    primary: 'default',
    secondary: 'secondary',
    outline: 'outline',
    danger: 'destructive',
    ghost: 'ghost',
    link: 'link'
  };

  const sizeMap = {
    default: 'default',
    sm: 'sm',
    xs: 'sm',
    lg: 'lg',
    icon: 'icon',
    close: 'icon',
    'square-sm': 'icon-sm'
  };

  let primitiveVariant = $derived(variantMap[variant] || 'default');
  let primitiveSize = $derived(sizeMap[size] || 'default');
  let sizeClassName = $derived({
    xs: 'ui-button--size-xs',
    close: 'ui-button--size-close',
    'square-sm': 'ui-button--size-square-sm'
  }[size] || '');
</script>

<PrimitiveButton
  href={href}
  {type}
  variant={primitiveVariant}
  size={primitiveSize}
  {onclick}
  {onfocus}
  {onblur}
  class={cn(sizeClassName, className)}
  {...rest}
>
  {@render children?.()}
</PrimitiveButton>
