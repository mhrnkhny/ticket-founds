import { cache } from 'react';

/** One consistent "now" per server request, so every relative time on a page agrees. */
export const requestNow = cache(() => new Date());
