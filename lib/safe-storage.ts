import type { StateStorage } from "zustand/middleware";

const noop: StateStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

/**
 * `localStorage` in the browser; an inert store during SSR. (On Node ≥ 25 the global
 * `localStorage` is a warning-emitting stub, so we never touch it server-side.)
 */
export const getSafeStorage = (): StateStorage => (typeof window === "undefined" ? noop : window.localStorage);
