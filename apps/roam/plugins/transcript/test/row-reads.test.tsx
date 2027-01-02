// What a person's message needs as it is drawn, its height, read once for all rows of a commit: nothing of ours writes to the
// page between two of those reads (`MessageText` of Elanor reads in a layout effect), or the browser lays the page out anew
// for each message of the rows that came in (seven to ten times in one commit, up to half of a long frame in Safari).

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { waitFor } from "@testing-library/dom";
import { transcriptPage } from "./transcript-page.tsx";

it("the messages of the rows drawn together read their heights with no write between them, in WebKit's way too", async (t) => {
	const supports = CSS.supports.bind(CSS);
	t.mock.method(CSS, "supports", (key: string, value?: string) =>
		value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
	);
	const { show, page, reader, probe } = await transcriptPage({ name: "Reads" }, async () => ({}));
	const writer = await probe();
	const code = Array.from({ length: 40 }, (_, at) => `const a${at} = ${at};`).join("\n");
	for (let at = 0; at < 6; at++) {
		await writer.say({ from: reader, text: `Message ${at}` }, context);
		await writer.call({ tool: "lookup", what: "ls", result: "a b" }, context);
		const text = `## Head ${at}\n\nWords.\n\n- an item\n\n\`\`\`ts\n${code}\n\`\`\`\n\n> quoted`;
		await writer.stream({ text, deltas: 1 }, context);
	}
	const writes = new MutationObserver(() => {});
	writes.observe(document.body, { attributes: true, characterData: true, childList: true, subtree: true });
	t.after(() => writes.disconnect());
	let reads = 0;
	const between: string[] = [];
	const read = Element.prototype.getBoundingClientRect;
	t.mock.method(Element.prototype, "getBoundingClientRect", function (this: Element) {
		if (
			this.previousElementSibling?.getAttribute("aria-hidden") === "true" &&
			this.closest("[data-transcript-user]") !== null
		) {
			reads++;
			const since = writes.takeRecords();
			// A commit begins with the elements it puts in.
			if (!since.some(({ type }) => type === "childList"))
				between.push(
					...since.map(({ target, attributeName }) => `${attributeName} on ${(target as Element).localName}`),
				);
		}
		return read.call(this);
	});
	show();
	await page.loaded();
	await waitFor(() =>
		assert.equal(document.querySelectorAll("[data-row-key][data-split-code]").length, 6, "each row's code"),
	);
	assert.ok(reads >= 6, `${reads} reads`);
	assert.deepEqual(between, []);
});
