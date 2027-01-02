// iOS sends no click for a tap where something that can be pressed was drawn since the finger touched, anywhere in the page,
// also far out of view: it takes the tap for a hover that opened a menu (WebKit's `ContentChangeObserver`). An answer being
// written brings such things all the time, a Copy button with each code block, and one tap in four did nothing: on the menu
// button, on a chat in the drawer, on Stop. So what a conversation draws waits while a still finger is down (what it is sent,
// a page of earlier rows, rows the list draws or wakes at rest), and goes on with the click. Whatever is under the finger:
// the backdrop beside an open drawer is a plain box, and a tap on a chat's text closes the keyboard. A finger that moves
// and one that stays down hold nothing back.

import { reportError } from "@earendil-works/pi-roam/v1";

/**
 * A finger down for longer may no longer tap, and the writing goes on. Over 400 ms: iOS has a click wait for a timer that
 * the touch started and that is shorter.
 */
const LONGEST_TAP_MS = 500;
/** Lifted, a finger that tapped something is heard of again within this time (its click 40 ms in the middle, 95 at most). */
const LIFTED_MS = 200;
/** Once iOS says with a `mouseover` that it is at the tap, the click may take longer (once 446 ms in all). */
const CLICK_MS = 400;
/** A finger that moved this many pixels scrolls or drags. */
const STILL_PX = 10;

/** Whether a finger may be tapping, and what waits until it has. */
class Taps {
	#followers = 0;
	#from: { readonly x: number; readonly y: number } | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#waiting: (() => void)[] = [];
	/** Since when something waits. */
	#since = 0;

	/** Whether a finger may be tapping now. */
	get underWay(): boolean {
		return this.#from !== undefined;
	}

	/** Runs `draw` at once, or once the finger has tapped, in the order asked. */
	after(draw: () => void): void {
		if (this.#from === undefined) draw();
		else if (this.#waiting.push(draw) === 1) this.#since = performance.now();
	}

	/** Hears the page's taps until the answer is called. In WebKit with a touchscreen only: elsewhere each tap clicks. */
	follow(): () => void {
		if (!CSS.supports("font", "-apple-system-body") || !matchMedia("(any-pointer: coarse)").matches) return () => {};
		if (this.#followers++ === 0) for (const [type, heard] of this.#heard) addEventListener(type, heard, QUIET);
		let follows = true;
		return () => {
			if (!follows) return;
			follows = false;
			if (--this.#followers > 0) return;
			for (const [type, heard] of this.#heard) removeEventListener(type, heard, QUIET);
			this.#over();
		};
	}

	readonly #over = (): void => {
		clearTimeout(this.#timer);
		this.#from = undefined;
		const waiting = this.#waiting;
		this.#waiting = [];
		// Each for itself: another conversation's may wait here too.
		for (const draw of waiting)
			try {
				draw();
			} catch (error) {
				reportError("transcript: what waited for a tap", error);
			}
	};

	#wait(ms: number): void {
		clearTimeout(this.#timer);
		this.#timer = setTimeout(this.#over, ms);
	}

	readonly #heard: readonly (readonly [string, (event: Event) => void])[] = [
		[
			"touchstart",
			(event) => {
				const { touches } = event as TouchEvent;
				if (touches.length !== 1) return this.#over();
				// Tap after tap and no click: what waited since an earlier one comes, if at the cost of this one.
				if (this.#waiting.length > 0 && performance.now() - this.#since > LONGEST_TAP_MS) return this.#over();
				this.#from = { x: touches[0]!.clientX, y: touches[0]!.clientY };
				this.#wait(LONGEST_TAP_MS);
			},
		],
		[
			"touchmove",
			(event) => {
				const touch = (event as TouchEvent).touches[0];
				if (this.#from === undefined || touch === undefined) return;
				if (Math.hypot(touch.clientX - this.#from.x, touch.clientY - this.#from.y) > STILL_PX) this.#over();
			},
		],
		["touchend", () => this.#from !== undefined && this.#wait(LIFTED_MS)],
		["mouseover", () => this.#from !== undefined && this.#wait(CLICK_MS)],
		["touchcancel", this.#over],
		// Once everyone has heard it.
		["click", () => this.#from !== undefined && this.#wait(0)],
	];
}

const QUIET = { capture: true, passive: true };

/** The page's. */
export const TAPS = new Taps();
