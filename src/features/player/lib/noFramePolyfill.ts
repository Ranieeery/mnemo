/**
 * Stands in for `rvfc-polyfill` (see `vite.config.ts`), which JASSUB always imports: it is GPL-3.0, so it cannot ship
 * with Mnemo (MIT), and it only adds `requestVideoFrameCallback`, which the webviews have. Without that method the
 * styled subtitles are not started.
 */
export const isStandIn = true;
