// Elanor's search bar with its filters named in its rules (`src/web/filter-bar-rules.ts`), in Chromium, which rewrites
// nothing by itself: at every width and with every number of filters it lays out as by Elanor's own rules.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Drawer, SearchAndFilterBar } from "@earendil-works/elanor-react";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { nameFilters } from "../src/web/filter-bar-rules.ts";

const COUNTS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** Around each width of Elanor's (41.5, 54.25, 67 and 75.5rem, and narrow). */
const WIDTHS = [320, 640, 680, 860, 880, 1060, 1090, 1190, 1230, 1500];

function Bars({ width }: { readonly width: number }) {
	return (
		<div data-bars={width} style={{ inlineSize: width }}>
			{COUNTS.flatMap((count) =>
				[false, true].map((trigger) => (
					<SearchAndFilterBar.Root aria-label="Bar" key={`${count} ${trigger}`} role="search">
						<SearchAndFilterBar.Search>
							<input aria-label="Search" />
						</SearchAndFilterBar.Search>
						<SearchAndFilterBar.Filters layout="tracks">
							{COUNTS.slice(0, count).map((at) => (
								<button key={at} type="button">{`Filter ${at}`}</button>
							))}
						</SearchAndFilterBar.Filters>
						{trigger ? <SearchAndFilterBar.FiltersTrigger>Filters</SearchAndFilterBar.FiltersTrigger> : null}
					</SearchAndFilterBar.Root>
				)),
			)}
		</div>
	);
}

describe("the search bar's rules with its filters named", () => {
	it("lay it out as Elanor's own, and are WebKit's alone", async (t) => {
		const page = await componentPage({ builtIns: [], viewport: { ...DESKTOP, width: 1600 } });
		page.render(
			<Drawer.Root>
				{WIDTHS.map((width) => (
					<Bars key={width} width={width} />
				))}
			</Drawer.Root>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-bars]").length, WIDTHS.length));
		// The tests' stylesheet comes from another origin, whose rules no page may read: the same text as a sheet of ours.
		const sheet = new CSSStyleSheet();
		let rules = "";
		for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
			if (new URL(link.href).origin === location.origin) continue;
			rules += await (await fetch(link.href)).text();
			link.remove();
		}
		sheet.replaceSync(rules);
		document.adoptedStyleSheets = [sheet];
		const elements = [...document.querySelectorAll("[data-bars] *")];
		const boxes = () =>
			elements.map((element) => {
				const { x, y, width, height } = element.getBoundingClientRect();
				return `${getComputedStyle(element).display} ${[x, y, width, height].map(Math.round).join(" ")}`;
			});
		const before = boxes();
		assert.ok(new Set(before).size > 100, `${new Set(before).size} places`);
		const unnamed = () => JSON.stringify(rulesOf(sheet)).match(/> ?:nth-child\(/g)?.length ?? 0;
		const counted = unnamed();
		assert.ok(counted > 0, "Elanor's rules count the filters");
		assert.equal(nameFilters([sheet]), 0, "only Safari asks them of every element");
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		assert.ok(nameFilters([sheet]) > 0);
		assert.equal(unnamed(), 0, "none is left without the filter's class");
		const after = boxes();
		const differ = elements.flatMap((element, at) =>
			before[at] === after[at] ? [] : [`${element.className}: ${before[at]} became ${after[at]}`],
		);
		assert.deepEqual(differ.slice(0, 5), []);
		assert.equal(nameFilters([sheet]), 0, "nothing is left to name");
	});
});

/** The selectors with `:has()` in `group`, through its layers and container queries. */
function rulesOf(group: CSSStyleSheet | CSSGroupingRule): string[] {
	return [...group.cssRules].flatMap((rule) => {
		if (rule instanceof CSSStyleRule) return rule.selectorText.includes(":has(") ? [rule.selectorText] : [];
		return rule instanceof CSSGroupingRule ? rulesOf(rule) : [];
	});
}
