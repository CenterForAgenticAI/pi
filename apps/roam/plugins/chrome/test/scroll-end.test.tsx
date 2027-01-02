// Back at either end of a growing, reversed transcript: zero is only the end it used to have.
// Chromium stops at zero, so supply the positive positions that Safari actually reaches.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Scrollers } from "../scrollers.ts";

describe("Back while a reversed list grows past zero", () => {
	it("keeps a reader by their row until they reach the new end", async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(
			<main>
				<div
					data-scroll-end="300"
					data-follows-end=""
					style={{ height: 100, display: "flex", flexDirection: "column-reverse", overflow: "auto" }}
				>
					<div style={{ height: 200, flex: "none" }}>
						<div data-scroll-anchor="entry:7" style={{ height: 500 }} />
					</div>
				</div>
			</main>,
		);
		await page.loaded();
		const main = document.querySelector<HTMLElement>("main:has([data-scroll-end])")!;
		const list = main.querySelector<HTMLElement>("[data-scroll-end]")!;
		const scrollers = new Scrollers(main);
		try {
			let top = 20;
			Object.defineProperty(list, "scrollTop", { get: () => top });
			list.dispatchEvent(new Event("scroll"));
			const kept = scrollers.take();
			assert.equal(kept[0]![3], false, "still 280 pixels to go");
			assert.equal(kept[0]![4][0]![0], "entry:7");
			top = 300;
			const end = scrollers.take();
			assert.equal(end[0]![3], true, "at the new end");
			scrollers.restore(end);
			assert.equal(list.dataset.restoring, "end", "follow on Back");
			delete list.dataset.scrollEnd;
			top = 0;
			assert.equal(scrollers.take()[0]![3], true, "a reversed list without the mark still ends at zero");
		} finally {
			scrollers.close();
		}
	});

	it("looks for the place of a list following its end once, not at every line written", async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(
			<main data-scroll-name="other">
				<div data-scroll-name="chat">
					<div data-list="" style={{ height: 100, overflow: "auto" }}>
						<div style={{ height: 300 }} />
					</div>
				</div>
			</main>,
		);
		await page.loaded();
		const list = document.querySelector<HTMLElement>("[data-list]")!;
		const main = list.closest("main")!;
		const scrollers = new Scrollers(main);
		let looks = 0;
		const query = main.querySelectorAll.bind(main);
		main.querySelectorAll = ((selector: string) => {
			if (selector.includes("data-scroll-name")) looks++;
			return query(selector);
		}) as typeof main.querySelectorAll;
		const line = async (by: number, to: () => number) => {
			(list.firstElementChild as HTMLElement).style.height = `${list.scrollHeight + by}px`;
			const rested = new Promise((resolve) => list.addEventListener("scrollend", resolve, { once: true }));
			list.scrollTop = to();
			await rested;
		};
		try {
			for (let at = 0; at < 8; at++) await line(20, () => list.scrollHeight);
			assert.equal(looks, 1, "looked for its place");
			// Away from the end and back it is another place each time.
			await line(0, () => 50);
			await line(0, () => list.scrollHeight);
			assert.ok(looks > 1, "again once it left its end");
		} finally {
			scrollers.close();
		}
	});
});
