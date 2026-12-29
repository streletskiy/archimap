<script>
  let { imageUrl } = $props();
</script>

<div class="relative hidden bg-muted md:block" aria-hidden="true">
  <img class="absolute inset-0 size-full object-cover object-top" src={imageUrl} alt="" loading="lazy" decoding="async" />
</div>
