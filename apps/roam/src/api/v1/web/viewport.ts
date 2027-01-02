// Whether the page's viewport is a phone's (below 48rem): the one rule the page's phone and desktop forms take. The
// viewport needs no measuring: its media query answers at once, so the form is known before a component's first
// render, and nothing is drawn by a guess (target §18).

import { useSyncExternalStore } from "react";
import { BACKGROUND_CONTEXT, reportError } from "../index.ts";

/** Whether the viewport is narrower than 48rem now, following it as it crosses. */
export function useNarrowViewport(): boolean {
	return useSyncExternalStore(subscribe, isNarrow);
}

/** Below 48rem of the viewport. */
const NARROW = "(width < 48rem)";

/** Whether the viewport is narrow now. */
function isNarrow(): boolean {
	return narrowQuery().matches;
}

/** Who follows the viewport (`subscribe`), and what ends the one listener that tells them. */
const followers = new Set<() => void>();
let unlisten: (() => void) | undefined;

/**
 * Subscribes `changed` to the viewport crossing 48rem. One listener for all of them, so the page changes its form in one
 * render: WebKit runs the microtasks after each listener, and React drew the page once for every one of them, in the
 * phone's form here and the desktop's there (as the readers of the address, `route.ts`).
 */
function subscribe(changed: () => void): () => void {
	followers.add(changed);
	if (unlisten === undefined) {
		const list = narrowQuery();
		// Each on its own: one that throws is reported, and keeps no other from hearing.
		const tell = () => {
			for (const follower of followers) {
				try {
					follower();
				} catch (error) {
					reportError("pi-roam web: a follower of the viewport failed", error, BACKGROUND_CONTEXT);
				}
			}
		};
		list.addEventListener("change", tell);
		unlisten = () => list.removeEventListener("change", tell);
	}
	return () => {
		followers.delete(changed);
		if (followers.size > 0) return;
		unlisten?.();
		unlisten = undefined;
	};
}

/**
 * The page's one query for 48rem, made on first use (never at import: `/v1/web` is imported in Node too), so a render
 * reads it without making another and every subscriber listens on the same one.
 */
let query: MediaQueryList | undefined;

/** The page's query, made at its first use. */
function narrowQuery(): MediaQueryList {
	query ??= matchMedia(NARROW);
	return query;
}
