// A tap while an answer is written, in WebKit's way on a phone (`taps.ts`; forced in Chromium, as `row-effects.test.tsx`
// does): iOS drops a tap where something that can be pressed comes into the view before its click. None comes, and the
// writing waits for nothing longer than a tap.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { TAPS } from "../taps.ts";
import { transcriptPage } from "./transcript-page.tsx";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const controls = () => document.querySelectorAll("[data-transcript-scroller] button").length;
const words = () => document.querySelector("[data-transcript-scroller]")!.textContent!;

/** A chat with an answer being written, a button beside it, and a finger for it. */
async function writing(t: TestContext) {
	const supports = CSS.supports.bind(CSS);
	t.mock.method(CSS, "supports", (key: string, value?: string) =>
		value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
	);
	const world = await transcriptPage({ name: "Taps", viewport: PHONE }, async () => ({}));
	const writer = await world.probe();
	const write = (text: string) =>
		writer.stream({ text, deltas: 1, startedAt: ids.epochMs(5_000), commit: false }, context);
	await write("The first words.");
	world.show();
	await world.page.loaded();
	await waitFor(() => assert.match(words(), /first words/));
	const button = document.body.appendChild(document.createElement("button"));
	button.textContent = "Menu";
	t.after(() => button.remove());
	const finger = (type: string, on: Element = button, y = 20) => {
		const touch = new Touch({ identifier: 1, target: on, clientX: 20, clientY: y });
		const down = type === "touchend" ? [] : [touch];
		on.dispatchEvent(
			new TouchEvent(type, { bubbles: true, cancelable: true, touches: down, changedTouches: [touch] }),
		);
	};
	const code = () => write("The first words.\n\n```ts\nconst a = 1;\n```\n\nAnd the last.");
	return { button, finger, code, before: controls() };
}

describe("a tap while an answer is written, in WebKit on a phone", () => {
	it("gets its click before a button comes into the view, and the writing goes on with it", async (t) => {
		const { button, finger, code, before } = await writing(t);
		finger("touchstart");
		await code();
		await wait(120);
		finger("touchend");
		await wait(60);
		assert.equal(controls(), before, "no button came while the finger tapped");
		assert.doesNotMatch(words(), /const a/, "nor the code around it");
		let atClick: number | undefined;
		const heard = () => {
			atClick = controls();
		};
		button.addEventListener("click", heard, { once: true });
		button.click();
		assert.equal(atClick, before);
		const clicked = performance.now();
		await waitFor(() => assert.ok(controls() > before, "the code's Copy"));
		assert.match(words(), /And the last/);
		assert.ok(performance.now() - clicked < 250, `${performance.now() - clicked} ms after the click`);
	});

	// A drawer's backdrop, a menu's or a dialog's; the text, where a tap closes the keyboard.
	for (const on of ["a plain box beside what is open", "the chat's own text"])
		it(`waits for a tap on ${on} just the same`, async (t) => {
			const { finger, code, before } = await writing(t);
			const box = document.body.appendChild(document.createElement("div"));
			t.after(() => box.remove());
			const text = [...document.querySelectorAll("[data-transcript-scroller] p")].at(-1)!;
			const target = on === "the chat's own text" ? text : box;
			finger("touchstart", target);
			await code();
			await wait(120);
			finger("touchend", target);
			// iOS at the tap: its click may still take a while.
			target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
			await wait(250);
			assert.equal(controls(), before, "no button came before the click");
			target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
			await waitFor(() => assert.ok(controls() > before));
		});

	// iOS has the click wait for a timer of up to 400 ms that began in one of these, and drops it where that timer draws.
	it("begins no timer a click would wait for, as the page hears the finger and the mouse of its tap", async (t) => {
		const { button, finger, code, before } = await writing(t);
		const text = [...document.querySelectorAll("[data-transcript-scroller] p")].at(-1)!;
		let hearing = "";
		const begun: string[] = [];
		const begin = window.setTimeout.bind(window);
		t.mock.method(window, "setTimeout", (run: () => void, ms = 0, ...rest: unknown[]) => {
			if (hearing !== "" && ms <= 400) begun.push(`${hearing}: ${ms} ms`);
			return begin(run, ms, ...rest);
		});
		const hears = (type: string, send: () => void) => {
			hearing = type;
			send();
			hearing = "";
		};
		for (const target of [button, text]) {
			hears("touchstart", () => finger("touchstart", target));
			await wait(60);
			finger("touchend", target);
			for (const type of ["mouseover", "mousemove"])
				hears(type, () => target.dispatchEvent(new MouseEvent(type, { bubbles: true })));
			if (target === text) await code();
			await wait(20);
			if (target === button) target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
			await wait(20);
		}
		assert.deepEqual(begun, []);
		// That click never came: the writing goes on by the timer of the lift.
		await waitFor(() => assert.ok(controls() > before));
	});

	it("goes on soon after a finger that lifts and taps nothing", async (t) => {
		const { finger, code, before } = await writing(t);
		const text = [...document.querySelectorAll("[data-transcript-scroller] p")].at(-1)!;
		finger("touchstart", text);
		await code();
		await wait(60);
		assert.equal(controls(), before);
		const lifted = performance.now();
		finger("touchend", text);
		await waitFor(() => assert.ok(controls() > before));
		assert.ok(performance.now() - lifted < 380, `${performance.now() - lifted} ms`);
	});

	it("goes on at once as the finger drags", async (t) => {
		const { finger, code, before } = await writing(t);
		finger("touchstart");
		await code();
		await wait(80);
		assert.equal(controls(), before);
		finger("touchmove", undefined, 34);
		await waitFor(() => assert.ok(controls() > before), { timeout: 200 });
		finger("touchend");
	});

	it("goes on after half a second with a finger that stays down", async (t) => {
		const { finger, code, before } = await writing(t);
		const down = performance.now();
		finger("touchstart");
		await code();
		await waitFor(() => assert.ok(controls() > before), { timeout: 2000 });
		const held = performance.now() - down;
		assert.ok(held > 400 && held < 900, `${held} ms`);
		finger("touchend");
	});

	it("goes on between taps that bring no click", async (t) => {
		const { finger, code, before } = await writing(t);
		let taps = 0;
		const tapping = (async () => {
			for (; taps < 12 && controls() === before; taps++) {
				finger("touchstart");
				await wait(60);
				finger("touchend");
				await wait(100);
			}
		})();
		await wait(30);
		await code();
		await tapping;
		assert.ok(taps > 1 && taps < 8, `after ${taps} taps of 160 ms`);
	});

	it("lets a code block that got wide during the tap fade at its edge, with no scroll after", async (t) => {
		const { button, finger, code } = await writing(t);
		await code();
		const box = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-transcript-markdown] [data-fade]");
			assert.ok(found !== null);
			return found;
		});
		await wait(600);
		assert.ok(!box.hasAttribute("data-transcript-fade"), "it fits");
		finger("touchstart");
		box.firstElementChild!.setAttribute("style", "min-width: 2000px");
		await wait(120);
		finger("touchend");
		button.click();
		await waitFor(() => assert.ok(box.hasAttribute("data-transcript-fade"), "wide now"));
	});

	it("draws the rest where one that waited fails", async (t) => {
		const { button, finger } = await writing(t);
		const said = t.mock.method(console, "error", () => {});
		const drawn: string[] = [];
		finger("touchstart");
		TAPS.after(() => drawn.push("one"));
		TAPS.after(() => {
			throw new Error("broken");
		});
		TAPS.after(() => drawn.push("three"));
		await wait(60);
		assert.deepEqual(drawn, [], "all wait");
		finger("touchend");
		button.click();
		await waitFor(() => assert.deepEqual(drawn, ["one", "three"]));
		assert.ok(said.mock.calls.some(({ arguments: [line] }) => /waited for a tap.*broken/.test(String(line))));
	});
});
