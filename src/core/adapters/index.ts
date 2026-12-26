import { genericAdapter } from './generic';
import type { SiteAdapter } from './types';

/** Site-specific adapters go first; the generic one accepts any page. */
export const adapters: SiteAdapter[] = [genericAdapter];
export const adapterFor = (location: Location): SiteAdapter => adapters.find((a) => a.matches(location))!;
