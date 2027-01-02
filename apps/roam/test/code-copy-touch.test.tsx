// A code block's Copy on a touch screen (`src/web/page.css`), in Chromium: over the first line, the code as wide as its
// block, its longest line clear of it once scrolled to its end, in either direction of the page; a block without Copy, one
// with a header and a line of code stay as Elanor has them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CodeSnippet, CopyButton } from "@earendil-works/elanor-react";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { ComponentProps } from "react";

const LONG = `const words = "${"a long line ".repeat(12)}";`;
const CODE = ["first();", LONG, ...Array.from({ length: 10 }, (_, at) => `line(${at});`)].join("\n");

/** A snippet drawn on a phone in a page that reads `dir`, and its parts. */
async function drawn(props: Partial<ComponentProps<typeof CodeSnippet>>, dir: "ltr" | "rtl" = "ltr") {
	const page = await componentPage({ viewport: PHONE, builtIns: [] });
	page.render(
		<div dir={dir} style={{ inlineSize: 340 }}>
			<CodeSnippet fade {...props}>
				{props.children ?? CODE}
			</CodeSnippet>
		</div>,
	);
	await page.loaded();
	assert.ok(matchMedia("(hover: none)").matches, "a touch screen");
	const block = document.querySelector<HTMLElement>("[data-code-snippet]")!;
	const scroller = block.querySelector<HTMLElement>("[data-fade]")!;
	const pre = scroller.querySelector("pre")!;
	const slot = block.querySelector<HTMLElement>(":scope > span");
	/** Where the letter at `at` of the code stands. */
	const letter = (at: number) => {
		const text = pre.querySelector("code")!.firstChild!;
		const range = document.createRange();
		range.setStart(text, at);
		range.setEnd(text, at + 1);
		return range.getBoundingClientRect();
	};
	return { block, scroller, pre, slot, letter };
}

const copy = <CopyButton value="x" />;

describe("a code block's Copy on a touch screen", () => {
	for (const dir of ["ltr", "rtl"] as const)
		it(`lies over the first line, the code as wide as the block, in a page that reads ${dir}`, async () => {
			const { block, scroller, slot, letter } = await drawn({ actions: copy }, dir);
			const box = block.getBoundingClientRect();
			assert.equal(scroller.getBoundingClientRect().width, box.width, "no column of its own");
			const over = slot!.getBoundingClientRect();
			assert.equal(over.top, box.top);
			assert.equal(dir === "ltr" ? over.right - box.right : over.left - box.left, 0, "at the page's end side");
			const line = letter(0);
			const below = letter(CODE.indexOf(LONG));
			assert.ok(
				over.bottom >= line.bottom - 1 && over.bottom <= below.top + 1,
				`ends with that line: ${over.bottom}`,
			);
			assert.equal(getComputedStyle(slot!).borderStartEndRadius, getComputedStyle(block).borderStartEndRadius);
			// The button, and all of its target, takes the press: nothing lies over it, nothing cuts it.
			const button = slot!.querySelector("button")!;
			const at = button.getBoundingClientRect();
			assert.ok(Math.abs((at.top + at.bottom) / 2 - (line.top + line.bottom) / 2) <= 1, "level with that line");
			for (const [x, y] of [
				[(at.left + at.right) / 2, (at.top + at.bottom) / 2],
				[at.left + 1, at.top + 1],
				[at.right - 1, at.bottom - 1],
			] as const)
				assert.ok(button.contains(document.elementFromPoint(x, y)), `a press at ${x}, ${y}`);
			// Nothing of the code stays under it: one side is clear as it stands, the other scrolled to its end.
			if (dir === "ltr") {
				scroller.scrollLeft = scroller.scrollWidth;
				assert.ok(
					letter(CODE.indexOf(LONG) + LONG.length - 1).right <= over.left,
					"the longest line's last letter",
				);
			} else assert.ok(letter(0).left >= over.right, "the first letters");
		});

	it("takes no room in a block that has none", async () => {
		const { slot, pre } = await drawn({});
		assert.equal(slot, null);
		const { paddingLeft, paddingRight } = getComputedStyle(pre);
		assert.equal(paddingRight, paddingLeft);
	});

	it("stands in the header where there is one", async () => {
		const { slot, pre } = await drawn({ actions: copy, languageName: "TypeScript" });
		assert.equal(slot, null);
		const { paddingLeft, paddingRight } = getComputedStyle(pre);
		assert.equal(paddingRight, paddingLeft);
	});

	it("stands beside a line of code, as Elanor has it", async () => {
		const { slot, scroller } = await drawn({ actions: copy, variant: "line", children: "npm test" });
		assert.equal(getComputedStyle(slot!).position, "static");
		assert.ok(slot!.getBoundingClientRect().left >= scroller.getBoundingClientRect().right);
	});
});
