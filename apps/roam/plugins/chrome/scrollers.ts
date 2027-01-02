// The scrollers inside the main area at each history entry (`entry-scroll.ts`): a view's own panes keep their positions
// per entry as the main area does. A screen Back returns to is drawn anew, so its scrollers are new elements, and the
// browser's restoration keeps none of them.
//
// A scroller is known by its place below the main area: per element, its tag, its class and how many earlier siblings
// have both (a CSS module's class names its part; a state attribute, which changes, takes no part). One kept at a place
// no element takes again stays at its start; one inside another scrolled one is not kept. Below an element with a name
// (`data-scroll-name`: a transcript, a pane's view) the place counts from there, wherever that stands: the phone's form of
// a session and the desktop's draw the same view at different places. As the viewport crosses between them, the
// scrollers drawn anew are put back as at Back (`carry`).
//
// A scroller at its end is kept as at its end (`atEnd`): a list that grew meanwhile is put at its new end. Otherwise it
// is put back by its first drawn row carrying a `data-scroll-anchor` key, at that row's offset, however the rows above it
// measure now. While no such row is drawn, or too little above it, it carries `data-scroll-wanted` (the key of the first
// it showed), and a list loading in pages loads until that is in and answers `data-scroll-wanted-at`. It carries
// `data-restoring` meanwhile, so a list placing itself (the transcript, following its end) tells that scroll from its own.

import { EntryRecord, type EntryStorage } from "./entry-positions.ts";
import { chromePlugin } from "./plugin.ts";
import { type Aim, type Held, PERSON, QUIET_MS, restore, type Waiting } from "./restore.ts";

/**
 * An element's place below the main area: per element from the main area down, its tag, class and index among both; from
 * the nearest one with a name (`data-scroll-name`), that as `NAMED`, its name and its index among those of that name.
 */
export type Place = readonly (readonly [tag: string, className: string, index: number])[];

/**
 * A row a scroller is put back by: its `data-scroll-anchor` key, and its top's distance below the scroller's top edge
 * (less than 0: it starts above it). One that starts above it also has what stood at the edge inside it (`within`).
 */
export type ScrollAnchor = readonly [key: string, offset: number, within?: readonly Within[]];

/**
 * A step from a row down to the paragraph at the scroller's top edge: which of its parent's children, its tag, and its
 * top's distance below the edge. What is above it in a long row may measure otherwise once drawn anew: an answer
 * finished meanwhile, a page at another width.
 */
export type Within = readonly [index: number, tag: string, offset: number];

/**
 * A scroller kept: its place, its position, whether it was at its content's end, and the rows with a
 * `data-scroll-anchor` it showed, in order.
 */
export type KeptScroller = readonly [
	place: Place,
	top: number,
	left: number,
	end: boolean,
	anchors: readonly ScrollAnchor[],
];

/** What stands for the tag of an element known by its name (`Place`). */
const NAMED = "";

/** The session storage record of the scrollers' positions: an entry's id to its scrollers kept, the latest last. */
const RECORD = chromePlugin.id("scrollers");

/** The scrollers' positions per history entry, in the tab's session storage (`entry-positions.ts`). */
export function scrollerRecord(storage: EntryStorage | undefined): EntryRecord<readonly KeptScroller[]> {
	return new EntryRecord(storage, RECORD, readKept);
}

/** Within this many pixels of its content's end, a scroller is at its end (a transcript's own measure). */
const AT_END = 4;

/**
 * How long a list is held at its reader's row (`restore`): its rows come from a server, one answer of a slow one after
 * another, and once he is there, what he missed may still come in below him, or above.
 */
const ROWS: Held = { quiet: 3000, settled: QUIET_MS, most: 3000 };

/**
 * How long after a scroll's end a scroller's rows are read: once its page drew the last of it, and not for each of the
 * writes of a list that keeps its reader's row as an answer grows.
 */
const REST_MS = 50;

/** So many scroll events with no scroll's end among them are a reader's scroll, not a list's writes. */
const SCROLLING = 3;

/** The scrollers inside `main`: the ones the page scrolled, and the restore of an entry's. */
export class Scrollers {
	readonly #main: HTMLElement;
	/**
	 * Every element in the main area the page scrolled, until `take` finds it gone (also when a new element is heard:
	 * as many as the page scrolled between two steps), each held weakly: an element the main area lost (a view drawn
	 * anew in its place, as an apply of its plugin draws it) goes with its subtree before any step.
	 */
	readonly #scrolled = new Set<WeakRef<HTMLElement>>();
	/** The slot in `#scrolled` of each element there, so one scrolled again takes no second. */
	readonly #slots = new WeakMap<HTMLElement, WeakRef<HTMLElement>>();
	/**
	 * The restores of the entry arrived at still waiting, with what each puts back. One whose element leaves the main
	 * area ends (`#changed`): it would keep the element and what it holds.
	 */
	readonly #waiting = new Map<HTMLElement, { readonly restore: Waiting; readonly kept: KeptScroller }>();
	/** The scrollers of the entry arrived at that no element takes yet. */
	#pending: KeptScroller[] = [];
	/** Whether the pending scrollers' elements are looked for as the main area's elements come. */
	#searching = false;
	/** The main area's changes, observed while a restore waits or a pending scroller has no element yet (`#watch`). */
	readonly #changes = new MutationObserver((records) => this.#changed(records));
	#watching = false;
	/**
	 * The elements whose restore mark comes off at the next frame (restores that reached their position at once), held
	 * weakly, and that one frame, cancelled at `close`: a background tab draws no frame, and neither the elements nor
	 * this code may stay for it.
	 */
	#unmark: { readonly frame: number; readonly elements: WeakRef<HTMLElement>[] } | undefined;
	readonly #acted = () => this.#endSearch();
	readonly #heard = (event: Event) => {
		const target = event.target;
		if (target === this.#main || !(target instanceof HTMLElement)) return;
		this.#note(target);
		const rested = this.#rested.get(target);
		if (rested !== undefined) rested.moves++;
	};

	/**
	 * Where each scroller with a name stood when it last came to rest, for `carry`: as the page crosses between its forms,
	 * the one left is laid out at the new width already, its rows elsewhere. `moves`: its scroll events since its last
	 * scroll ended, one for a list's own write that keeps the reader's row, many as the reader scrolls.
	 */
	readonly #rested = new WeakMap<HTMLElement, { readonly kept: KeptScroller; moves: number }>();
	#resting:
		| { readonly timer: ReturnType<typeof setTimeout>; readonly elements: Set<WeakRef<HTMLElement>> }
		| undefined;
	readonly #rests = (event: Event) => {
		const target = event.target;
		if (!(target instanceof HTMLElement)) return;
		const rested = this.#rested.get(target);
		// A list following its end as an answer is written comes to rest at every line, still at its end.
		if (rested?.kept[3] && atEnd(target)) {
			rested.moves = 0;
			return;
		}
		const slot = this.#slots.get(target);
		if (slot === undefined || target.closest("[data-scroll-name]") === null) return;
		if (atEnd(target)) {
			this.#rested.set(target, { kept: standing(target, this.#main), moves: 0 });
			return;
		}
		if (rested?.kept[3]) this.#rested.delete(target);
		if (rested !== undefined) rested.moves = 0;
		this.#resting ??= { timer: setTimeout(() => this.#readRested(), REST_MS), elements: new Set() };
		this.#resting.elements.add(slot);
	};

	constructor(main: HTMLElement) {
		this.#main = main;
		main.addEventListener("scroll", this.#heard, { capture: true, passive: true });
		main.addEventListener("scrollend", this.#rests, { capture: true, passive: true });
	}

	/**
	 * The scrollers to keep for the entry left: each scrolled one still in the main area, at its position; one whose
	 * restore still waits, or no element took yet, at the position it waits for. Not one inside another scrolled one (a
	 * code block scrolled sideways in a transcript): what is drawn around it may differ when its place is drawn again
	 * (a list's rows), so its place could name another element.
	 */
	take(): readonly KeptScroller[] {
		return [...this.#pending, ...this.#taken().map(({ kept }) => kept)];
	}

	/** The scrolled elements to keep, each with where it is (`take`). */
	#taken(): { readonly element: HTMLElement; readonly kept: KeptScroller }[] {
		const taken: { readonly element: HTMLElement; readonly kept: KeptScroller }[] = [];
		const scrolled = this.#inMain();
		for (const element of scrolled) {
			if (scrolled.some((other) => other !== element && other.contains(element))) continue;
			const waiting = this.#waiting.get(element);
			if (waiting !== undefined && !waiting.restore.yielded()) {
				taken.push({ element, kept: waiting.kept });
				continue;
			}
			taken.push({ element, kept: standing(element, this.#main) });
		}
		return taken;
	}

	/**
	 * For a change of the page's form at one entry (the phone's and the desktop's): called before the document changes,
	 * it answers what to call after. Each scroller with a name (`Place`) that the other form draws anew is put back.
	 */
	carry(): () => void {
		const before = this.#taken().flatMap(({ element, kept }) => {
			const rested = this.#rested.get(element);
			const isShown = element.clientHeight > 0;
			// One the reader scrolls as the page crosses is read at the new width: near its place, not at it. One not laid
			// out (a pane behind another on a phone) has the place it rested at, or none.
			const isAtRest = rested !== undefined && (!isShown || rested.moves < SCROLLING);
			const at = isAtRest && !this.#waiting.has(element) ? rested.kept : isShown ? kept : undefined;
			return at !== undefined && isNamed(at) ? [{ element, at }] : [];
		});
		return () => {
			const gone = before.filter(({ element }) => !this.#main.contains(element));
			if (gone.length > 0) this.#put([...this.#pending, ...gone.map(({ at }) => at)]);
		};
	}

	/** Reads where the scrollers that came to rest stand (`#rested`). */
	#readRested(): void {
		// Set until its timer runs this.
		const { elements } = this.#resting!;
		this.#resting = undefined;
		for (const slot of elements) {
			const element = slot.deref();
			if (element === undefined || !this.#main.contains(element) || element.clientHeight === 0) continue;
			// Where it was put back by what stood at the edge in the other form, that stays what it goes by: turned to and fro,
			// a phone shows the same again.
			const was = this.#rested.get(element)?.kept;
			if (was !== undefined && !was[3] && stands(element, was)) continue;
			this.#rested.set(element, { kept: standing(element, this.#main), moves: 0 });
		}
	}

	/**
	 * Puts `kept` back: each scroller once an element takes its place, however late its screen draws it (its data
	 * loading), until the person acts on the main area or the page moves on (`stop`).
	 */
	restore(kept: readonly KeptScroller[]): void {
		this.stop();
		this.#put(kept);
	}

	/** Puts `kept` back, each once an element takes its place; other restores go on. */
	#put(kept: readonly KeptScroller[]): void {
		this.#pending = [...kept];
		this.#find();
		if (this.#pending.length > 0 && !this.#searching) {
			this.#searching = true;
			for (const type of PERSON) this.#main.addEventListener(type, this.#acted, { capture: true, passive: true });
		}
		this.#watch();
	}

	/** Ends the restores and the search of the entry arrived at (the page moved on). */
	stop(): void {
		this.#endSearch();
		for (const { restore } of [...this.#waiting.values()]) restore.stop();
		this.#waiting.clear();
		this.#watch();
	}

	/** Stops listening, and every restore (the frame unmounts); the restore marks still due come off now. */
	close(): void {
		this.stop();
		this.#main.removeEventListener("scroll", this.#heard, { capture: true });
		this.#main.removeEventListener("scrollend", this.#rests, { capture: true });
		clearTimeout(this.#resting?.timer);
		if (this.#unmark === undefined) return;
		cancelAnimationFrame(this.#unmark.frame);
		this.#unmarked();
	}

	/** Keeps `element` as scrolled, once; a new one first drops the slots of elements gone or out of the main area. */
	#note(element: HTMLElement): void {
		if (this.#slots.has(element)) return;
		this.#inMain();
		const slot = new WeakRef(element);
		this.#slots.set(element, slot);
		this.#scrolled.add(slot);
	}

	/** The scrolled elements still in the main area, in the order they were first scrolled; the others' slots dropped. */
	#inMain(): HTMLElement[] {
		const found: HTMLElement[] = [];
		for (const slot of this.#scrolled) {
			const element = slot.deref();
			if (element !== undefined && this.#main.contains(element)) {
				found.push(element);
				continue;
			}
			this.#scrolled.delete(slot);
			if (element !== undefined) this.#slots.delete(element);
		}
		return found;
	}

	/**
	 * The main area changed: a waiting restore whose element left it ends (a view drawn anew in its place, or gone),
	 * also where no search runs; the search looks for the pending scrollers' elements.
	 */
	#changed(records: readonly MutationRecord[]): void {
		if (this.#waiting.size > 0 && records.some((record) => record.removedNodes.length > 0))
			for (const [element, { restore }] of this.#waiting) if (!this.#main.contains(element)) restore.stop();
		if (this.#searching) {
			this.#find();
			if (this.#pending.length === 0) this.#endSearch();
		}
		this.#watch();
	}

	/** Observes the main area's changes while a restore waits or the search runs, and only then. */
	#watch(): void {
		const needed = this.#searching || this.#waiting.size > 0;
		if (needed === this.#watching) return;
		this.#watching = needed;
		if (needed) this.#changes.observe(this.#main, { childList: true, subtree: true });
		else this.#changes.disconnect();
	}

	/** Restores each pending scroller an element now takes the place of. */
	#find(): void {
		this.#pending = this.#pending.filter((kept) => {
			const element = elementAt(this.#main, kept[0]);
			if (element === undefined) return true;
			this.#note(element);
			// Left at its end, a list that follows its end itself (`data-follows-end`: the transcript) is told so for a
			// frame (`"end"`) and puts itself there: it owns its position (a message it reveals for this visit wins over
			// the end). Followed by the restore as its content grows, a running turn (never quiet) kept it restoring, and
			// the restore checked the layout at every change.
			if (kept[3] && element.dataset.followsEnd !== undefined) {
				element.dataset.restoring = "end";
				this.#unmarkAtFrame(element);
				return false;
			}
			const aim = aimOf(element, kept);
			// Marked from before its scroll until that scroll's event (dispatched before the next frame's callbacks), also
			// where the restore reaches the position at once and marks nothing: a list following its end on its own tells
			// the restore's scroll from its own by the mark, and a restore to its end (`"end"`), which it follows anyway,
			// from one to a place it must stay at (page.md, "Back keeps your own scrollers too").
			element.dataset.restoring = kept[3] ? "end" : "";
			const first = kept[4][0];
			const ended = () => {
				this.#waiting.delete(element);
				delete element.dataset.scrollWanted;
				this.#watch();
			};
			const restored = restore(element, aim, ended, first === undefined ? undefined : ROWS);
			if (isNamed(kept)) this.#rested.set(element, { kept, moves: 0 });
			if (restored.kind === "waiting") {
				this.#waiting.set(element, { restore: restored, kept });
				// The first row it showed, asked for while it is put back: a list that draws only some of its rows (a virtual
				// list) brings it in and says where it lies (page.md, "A list keeps its reader's row"), and goes on answering to
				// it where it gets another name (an answer that ended while the reader was away).
				if (first !== undefined) element.dataset.scrollWanted = first[0];
			} else this.#unmarkAtFrame(element);
			return false;
		});
	}

	/** Takes `element`'s restore mark off at the next frame (`#unmark`). */
	#unmarkAtFrame(element: HTMLElement): void {
		this.#unmark ??= { frame: requestAnimationFrame(() => this.#unmarked()), elements: [] };
		this.#unmark.elements.push(new WeakRef(element));
	}

	/** Takes the restore marks due off, but where a restore of the element waits by now (it keeps its mark). */
	#unmarked(): void {
		// Set from the frame's request until here (its frame runs, or `close` cancels it and calls this).
		const due = this.#unmark!.elements;
		this.#unmark = undefined;
		for (const slot of due) {
			const element = slot.deref();
			if (element !== undefined && !this.#waiting.has(element)) delete element.dataset.restoring;
		}
	}

	/** Stops looking for the pending scrollers' elements: they stay at their start. */
	#endSearch(): void {
		if (!this.#searching) return;
		this.#searching = false;
		for (const type of PERSON) this.#main.removeEventListener(type, this.#acted, { capture: true });
		this.#pending = [];
		this.#watch();
	}
}

/**
 * Whether `scroller` is at its content's end. Laid out from its end (`flex-direction: column-reverse`: the transcript
 * where the browser has no scroll anchoring), it counts from there: 0 at the end, negative above. Elsewhere 0 is the
 * start, never the end.
 */
function atEnd(scroller: HTMLElement): boolean {
	const top = scroller.scrollTop;
	// A list that follows its own end may stand on an old end while an answer
	// grows. Ask for the new end before taking a reader past zero for a follower.
	if (scroller.dataset.followsEnd !== undefined && scroller.dataset.scrollEnd !== undefined) {
		const end = Number(scroller.dataset.scrollEnd);
		if (Number.isFinite(end)) return end - top <= AT_END;
	}
	const style = getComputedStyle(scroller);
	if (style.display.endsWith("flex") && style.flexDirection === "column-reverse") return -top <= AT_END;
	return top > 0 && scroller.scrollHeight - scroller.clientHeight - top <= AT_END;
}

/** Where `element` stands in `main` now, as it is kept. */
function standing(element: HTMLElement, main: HTMLElement): KeptScroller {
	const end = atEnd(element);
	const anchors = end ? [] : anchorsShown(element);
	return [placeOf(element, main), element.scrollTop, element.scrollLeft, end, anchors];
}

/** Whether `element` stands where `kept` says, by its rows. */
function stands(element: HTMLElement, kept: KeptScroller): boolean {
	const { position, final } = aimOf(element, kept)();
	return final && Math.abs(position[0] - element.scrollTop) < 2;
}

/** Whether `kept`'s place starts at an element with a name. */
function isNamed(kept: KeptScroller): boolean {
	return kept[0][0]?.[0] === NAMED;
}

/** `element`'s place below `main` (`element` inside it). */
function placeOf(element: HTMLElement, main: HTMLElement): Place {
	const place: [string, string, number][] = [];
	for (let node: Element = element; node !== main; node = node.parentElement!) {
		const name = node.getAttribute("data-scroll-name");
		if (name !== null) {
			place.push([NAMED, name, namedIn(main, name).indexOf(node)]);
			break;
		}
		const [tag, className] = [node.tagName, node.getAttribute("class") ?? ""];
		let index = 0;
		for (let sibling = node.previousElementSibling; sibling !== null; sibling = sibling.previousElementSibling)
			if (sibling.tagName === tag && (sibling.getAttribute("class") ?? "") === className) index++;
		place.push([tag, className, index]);
	}
	return place.reverse();
}

/** The elements in `main` named `name`, in order (one conversation can stand in two panes). */
function namedIn(main: HTMLElement, name: string): Element[] {
	return [...main.querySelectorAll(`[data-scroll-name="${CSS.escape(name)}"]`)];
}

/** The element at `place` below `main`, where one is drawn there (an HTML element). */
function elementAt(main: HTMLElement, place: Place): HTMLElement | undefined {
	let node: Element = main;
	for (const [tag, className, index] of place) {
		if (tag === NAMED) {
			const named = namedIn(main, className)[index];
			if (named === undefined) return undefined;
			node = named;
			continue;
		}
		let found: Element | undefined;
		let count = 0;
		for (const child of node.children)
			if (child.tagName === tag && (child.getAttribute("class") ?? "") === className && count++ === index) {
				found = child;
				break;
			}
		if (found === undefined) return undefined;
		node = found;
	}
	return node instanceof HTMLElement && node !== main ? node : undefined;
}

/**
 * The rows with a `data-scroll-anchor` that `scroller` shows (any part of them inside its viewport), in order, each with
 * its top's distance below the viewport's top edge.
 */
function anchorsShown(scroller: HTMLElement): readonly ScrollAnchor[] {
	const view = viewTop(scroller);
	const bottom = view + scroller.clientHeight;
	const anchors: ScrollAnchor[] = [];
	for (const row of scroller.querySelectorAll<HTMLElement>("[data-scroll-anchor]")) {
		const { top, bottom: end } = row.getBoundingClientRect();
		if (end <= view || top >= bottom) continue;
		const within = top < view ? withinAt(row, view) : [];
		anchors.push(
			within.length === 0
				? [row.dataset.scrollAnchor!, top - view]
				: [row.dataset.scrollAnchor!, top - view, within],
		);
	}
	return anchors;
}

/** The steps from `row` down to what is at `view`, a place on the page inside it. */
function withinAt(row: Element, view: number): readonly Within[] {
	const steps: Within[] = [];
	for (let at: Element | undefined = row; at !== undefined && !TEXT.has(at.tagName); ) {
		const children: readonly Element[] = [...at.children];
		const index = children.findIndex((child) => child.getBoundingClientRect().bottom > view);
		const child = children[index];
		const top = child?.getBoundingClientRect().top;
		if (child === undefined || top === undefined || getComputedStyle(child).display.startsWith("inline")) break;
		steps.push([index, child.tagName, top - view]);
		// It begins below the edge: nothing inside it stands there.
		at = top < view ? child : undefined;
	}
	return steps;
}

/** What holds running text, as Markdown draws it: what is inside it is no place of its own. */
const TEXT: ReadonlySet<string> = new Set(["P", "PRE", "H1", "H2", "H3", "H4", "H5", "H6", "TR"]);

/** How far `row` and what it holds lie below where `anchor` had them: by the innermost of its steps found again. */
function shiftOf(row: Element, [, offset, within = []]: ScrollAnchor, view: number): number {
	let at = row;
	let was = offset;
	for (const [index, tag, top] of within) {
		const child = at.children[index];
		if (child === undefined || child.tagName !== tag || child.getBoundingClientRect().height === 0) break;
		[at, was] = [child, top];
	}
	return at.getBoundingClientRect().top - view - was;
}

/**
 * Where a kept scroller goes, worked out at each try of its restore: by the first of its rows drawn, put where it was
 * (however the rows above it measure now); until one is drawn, where the list says the first lies
 * (`data-scroll-wanted-at`, the list drawing the rows there), else at the pixel position on the way; without rows, the
 * position itself, or its content's end.
 */
function aimOf(scroller: HTMLElement, kept: KeptScroller): () => Aim {
	const [, top, left, end, anchors] = kept;
	// To the end where the content may have grown: one laid out from its end (`atEnd`) is there at its position, 0.
	const pixels: Aim = {
		position: [end && top > 0 ? Number.POSITIVE_INFINITY : top, left],
		final: anchors.length === 0,
	};
	return () => {
		for (const anchor of anchors) {
			const row = rowOf(scroller, anchor[0]);
			if (row === null) continue;
			const shift = shiftOf(row, anchor, viewTop(scroller));
			return { position: [scroller.scrollTop + shift, left], final: true };
		}
		// The list's answer: a number of its own writing, for the row the chrome asked for (`find`).
		const at = Number(scroller.dataset.scrollWantedAt);
		if (scroller.dataset.scrollWantedAt === undefined || !Number.isFinite(at)) return pixels;
		return { position: [at - anchors[0]![1], left], final: false };
	};
}

/**
 * The row of `scroller` with the `data-scroll-anchor` `key`, where it is drawn: also by a name it had before, which the
 * transcript's list puts on an empty element filling the row while that is asked for (`data-scroll-wanted`).
 */
function rowOf(scroller: HTMLElement, key: string): Element | null {
	const named = scroller.querySelector(`[data-scroll-anchor="${CSS.escape(key)}"]`);
	return named?.matches('[aria-hidden="true"]:empty') ? named.parentElement : named;
}

/** Where `scroller`'s viewport starts on the page: its content's top edge inside its border. */
function viewTop(scroller: HTMLElement): number {
	return scroller.getBoundingClientRect().top + scroller.clientTop;
}

/** An entry's stored scrollers: a list of places, positions, end marks and rows (none for anything broken). */
function readKept(value: unknown): readonly KeptScroller[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const kept: KeptScroller[] = [];
	for (const item of value) {
		if (!Array.isArray(item) || item.length !== 5) return undefined;
		const [place, top, left, end, rows] = item as unknown[];
		if (
			!Array.isArray(place) ||
			!Number.isFinite(top) ||
			!Number.isFinite(left) ||
			typeof end !== "boolean" ||
			!Array.isArray(rows)
		)
			return undefined;
		const anchors: ScrollAnchor[] = [];
		for (const row of rows as unknown[]) {
			if (!Array.isArray(row) || row.length > 3 || typeof row[0] !== "string" || !Number.isFinite(row[1]))
				return undefined;
			const within = row.length === 3 ? readWithin(row[2]) : [];
			if (within === undefined) return undefined;
			anchors.push(within.length === 0 ? [row[0], row[1] as number] : [row[0], row[1] as number, within]);
		}
		const read: [string, string, number][] = [];
		for (const step of place as unknown[]) {
			if (!Array.isArray(step) || step.length !== 3) return undefined;
			const [tag, className, index] = step as unknown[];
			if (typeof tag !== "string" || typeof className !== "string" || !Number.isInteger(index)) return undefined;
			read.push([tag, className, index as number]);
		}
		kept.push([read, top as number, left as number, end, anchors]);
	}
	return kept;
}

/** A stored row's steps (none for anything broken). */
function readWithin(value: unknown): readonly Within[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const within: Within[] = [];
	for (const step of value as unknown[]) {
		if (!Array.isArray(step) || step.length !== 3) return undefined;
		const [index, tag, offset] = step as unknown[];
		if (!Number.isInteger(index) || typeof tag !== "string" || !Number.isFinite(offset)) return undefined;
		within.push([index as number, tag, offset as number]);
	}
	return within;
}
