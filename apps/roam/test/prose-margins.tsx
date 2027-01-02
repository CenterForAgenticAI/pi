// Prose's spacing without a scope (`src/web/prose-rules.ts`) beside Elanor's own rules: what the tests of drawn Markdown
// compare, the base's own and the transcript's.

import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { unscopeProse } from "../src/web/prose-rules.ts";

const BLOCKS = {
	paragraph: "Words.",
	heading: "### Head",
	quote: "> Words.\n>\n> ### Head in it\n>\n> More.",
	quoteTitle: "> ## Title\n>\n> More.",
	list: "- a\n\n  #### Head in an item\n\n  b",
	code: "```ts\nconst a = 1;\n```",
	rule: "---",
	table: "| a |\n| --- |\n| 1 |",
	picture: "![A picture](/a.png)",
};

/** Every block of Markdown after every other. */
export const PAIRS = Object.values(BLOCKS).flatMap((a) => Object.values(BLOCKS).map((b) => `${a}\n\n${b}`));

/** The page's rules twice, Elanor's own and rewritten as in WebKit; `differ` names the margins that aren't the same. */
export async function bothRules(t: TestContext) {
	const page = await componentPage({ builtIns: [] });
	page.render(<p>Empty</p>);
	await page.loaded();
	let rules = "";
	for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
		rules += await (await fetch(link.href)).text();
		link.remove();
	}
	const own = new CSSStyleSheet();
	const rewritten = new CSSStyleSheet();
	own.replaceSync(rules);
	rewritten.replaceSync(rules);
	const supports = CSS.supports.bind(CSS);
	const mock = t.mock.method(CSS, "supports", (key: string, value?: string) =>
		value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
	);
	assert.equal(unscopeProse([rewritten]), 11);
	mock.mock.restore();
	const margins = (sheet: CSSStyleSheet, elements: readonly Element[]) => {
		document.adoptedStyleSheets = [sheet];
		return elements.map((element) => getComputedStyle(element).marginBlockStart);
	};
	const differ = (): string[] => {
		const elements = [...document.body.querySelectorAll("*")].filter(
			(element) => getComputedStyle(element).display !== "inline",
		);
		const before = margins(own, elements);
		const after = margins(rewritten, elements);
		return elements.flatMap((element, at) =>
			before[at] === after[at]
				? []
				: [
						`${before[at]} became ${after[at]}: ${element.previousElementSibling?.localName} + ${element.localName}`,
					],
		);
	};
	return { page, differ };
}
