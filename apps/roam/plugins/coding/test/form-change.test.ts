// A session as the viewport crosses between the phone's form and the desktop's (a phone turned on its side, a window drawn
// narrow): each form draws the conversation in a tree of its own, so its list is drawn anew. The reader stays at what
// they read, both ways, also while an answer is written below them and as Back comes after; at the end they stay at the
// end. What they wrote and the view beside it stay too.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { LISTENERS_APART } from "../../../test/held-traversals.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { beforeLoad, leaveTheEnd, NO_ANCHORING, rest, TO_END_SHOWN } from "../../../test/transcript-page.ts";

const TRANSCRIPT = "[data-transcript-scroller]";

/** The paragraph at the transcript's top edge: its words, how far its top is from the edge, and its list's own mark. */
type Read = { readonly words: string; readonly top: number; readonly form: string };

/** What is at the top edge, or the paragraph with `words`, in the list drawn now. */
const readOf = (words?: string) => `(() => {
	const list = [...document.querySelectorAll("${TRANSCRIPT}")].find((each) => each.clientHeight > 0);
	const edge = list.getBoundingClientRect().top;
	const words = ${JSON.stringify(words) ?? "undefined"};
	const at = [...list.querySelectorAll("p")].find((each) =>
		words === undefined ? each.getBoundingClientRect().bottom > edge + 1 : each.textContent === words);
	return at === undefined ? null : {
		words: at.textContent,
		top: Math.round(at.getBoundingClientRect().top - edge),
		form: document.querySelector("[data-coding-app]").dataset.codingApp,
	};
})()`;

/** The page drawn in `form`, its list at rest and let go of by the chrome. */
async function inForm(browser: Browser, form: "phone" | "desktop"): Promise<void> {
	await browser.wait(`(() => {
		const list = document.querySelector("[data-coding-app='${form}'] ${TRANSCRIPT}");
		return list !== null && list.dataset.restoring === undefined;
	})()`);
	await rest(browser);
}

/** Questions and answers of several paragraphs each, every one with words of its own. */
async function converse(w: CodingWorld, count: number, from = 0): Promise<void> {
	await w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
		for (let at = from; at < from + count; at++) {
			await writer.input(
				{ text: `Question ${at}`, author: { kind: "person", person: w.page.as.person, name: "Anna" } },
				ctx,
			);
			const paragraphs = Array.from(
				{ length: 12 },
				(_, n) => `Answer ${at}, part ${n}. ${"Some words. ".repeat(20)}`,
			);
			await writer.answer({ text: paragraphs.join("\n\n") }, ctx);
		}
	}, context);
}

describe("a session as the viewport crosses between its forms", { skip: BROWSER_SKIP }, () => {
	for (const [engine, script] of [
		["Chromium", undefined],
		["as WebKit lays the list out and calls its listeners", `${NO_ANCHORING};${LISTENERS_APART}`],
	] as const)
		it(`keeps the reader at what they read, both ways (${engine})`, async () => {
			const w = await codingWorld(PHONE, "light", "owner", ["test/plugins/transcript-answer"]);
			try {
				const { browser } = w.page;
				if (script !== undefined) await beforeLoad(browser, script);
				await converse(w, 8);
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "?app=pi.coding.app"));
				await browser.wait(`document.querySelector("${TRANSCRIPT}")?.textContent.includes("Answer 7, part 11.")`);
				await browser.type("[data-message]", "half a thought");
				await leaveTheEnd(browser);
				await browser.evaluate(`void (document.querySelector("${TRANSCRIPT}").scrollTop -= 2500)`);
				await rest(browser);
				await new Promise((resolve) => setTimeout(resolve, 300));
				const read = await browser.evaluate<Read>(readOf());
				assert.equal(read.form, "phone");
				for (const [form, viewport] of [
					["desktop", DESKTOP],
					["phone", PHONE],
				] as const) {
					// An answer comes in below meanwhile.
					await converse(w, 1, form === "desktop" ? 8 : 9);
					await browser.size(viewport);
					await inForm(browser, form);
					const now = await browser.evaluate<Read | null>(readOf(read.words));
					assert.ok(now !== null && Math.abs(now.top - read.top) <= 2, `${form}: ${now?.top} for ${read.top}`);
					assert.equal(await browser.evaluate(TO_END_SHOWN), true, "away from the end");
					assert.equal(
						await browser.evaluate(`document.querySelector("[data-message]").textContent`),
						"half a thought",
						"the draft",
					);
				}
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

	it("keeps them at the end, following it", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/transcript-answer"]);
		try {
			const { browser } = w.page;
			await converse(w, 4);
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "?app=pi.coding.app"));
			await browser.wait(`document.querySelector("${TRANSCRIPT}")?.textContent.includes("Answer 3, part 11.")`);
			await rest(browser);
			await browser.size(PHONE);
			await inForm(browser, "phone");
			await converse(w, 1, 4);
			await browser.wait(`document.querySelector("${TRANSCRIPT}").textContent.includes("Answer 4, part 11.")`);
			await rest(browser);
			assert.equal(await browser.evaluate(TO_END_SHOWN), false, "at the end");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
