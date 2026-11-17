import { createContext } from 'svelte';
import type { KarketplaceGateway } from './types';

// This is a context key, not a global gateway or cache.
const [getGateway, setGateway] = createContext<KarketplaceGateway>();
export const useGateway = getGateway;
export const setGatewayContext = setGateway;
