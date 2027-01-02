// Elanor's search bar counts its filters: `.layout:has(> .tracks > :nth-child(2))`, to eight. Safari files a `:has()` by
// what its last part names, this one under everything: it asks all seven of each element put into the page or taken out,
// and `:nth-child()` walks along the neighbours before it. For a piece of code, hundreds of words side by side, that was
// three quarters of what the page's own calls took to colour it and to let it go. Each of those children has the class
// `.filter`: here the rules say so, with the same weight, as the page starts and only in WebKit. Without a rule that
// names the class (another Elanor) they stay as they are.

const COUNTED = /(\.search-and-filter-bar-module_tracks__[\w-]+) ?> ?:nth-child\(/g;

const FILTER = /^\.search-and-filter-bar-module_tracks__[\w-]+ ?> ?(\.search-and-filter-bar-module_filter__[\w-]+)$/;

/** Names the filters in the search bar's rules in `sheets`, in WebKit; answers how many rules it wrote. */
export function nameFilters(sheets: Iterable<CSSStyleSheet>): number {
	// WebKit by its font, as the transcript's list knows it.
	if (!CSS.supports("font", "-apple-system-body")) return 0;
	let count = 0;
	for (const sheet of sheets) {
		// The page may not read a sheet of another origin.
		if (sheet.href !== null && new URL(sheet.href).origin !== location.origin) continue;
		const rules = [...sheet.cssRules].flatMap((rule) =>
			rule instanceof CSSLayerBlockRule && rule.name.startsWith("elanor") ? [...styleRules(rule)] : [],
		);
		let filter: string | undefined;
		const counted: CSSStyleRule[] = [];
		for (const rule of rules) {
			const text = rule.selectorText;
			filter ??= FILTER.exec(text)?.[1];
			if (text.search(COUNTED) !== -1) counted.push(rule);
		}
		if (filter === undefined) continue;
		for (const rule of counted)
			rule.selectorText = rule.selectorText.replaceAll(COUNTED, `:where($1) > ${filter}:nth-child(`);
		count += counted.length;
	}
	return count;
}

function* styleRules(group: CSSGroupingRule): Generator<CSSStyleRule> {
	for (const rule of group.cssRules) {
		if (rule instanceof CSSStyleRule) yield rule;
		else if (rule instanceof CSSGroupingRule) yield* styleRules(rule);
	}
}
