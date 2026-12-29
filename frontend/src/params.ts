import { defineParams } from '@sveltejs/kit/params';

export const params = defineParams({
  collection: (path: string) => /^(?:(?:category\/)?[\w-]+)?$/.test(path) ? path : undefined
});
