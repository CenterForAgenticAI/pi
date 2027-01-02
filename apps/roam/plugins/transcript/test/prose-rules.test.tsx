// Prose's spacing without a scope (`src/web/prose-rules.ts`) in the transcript's answers: the same margins as by Elanor's
// own rules, also at each letter of a growing answer.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { flushSync } from "react-dom";
import { bothRules, PAIRS } from "../../../test/prose-margins.tsx";
import { AnswerMarkdown } from "../answer-markdown.tsx";

describe("Prose's spacing without a scope, in an answer", () => {
	it("is Elanor's", async (t) => {
		const { page, differ } = await bothRules(t);
		flushSync(() => page.render(PAIRS.map((text) => <AnswerMarkdown key={text} text={text} />)));
		assert.deepEqual([...new Set(differ())], []);
	});

	it("is Elanor's at each letter of a growing answer", async (t) => {
		const { page, differ } = await bothRules(t);
		const text = "Words.\n\n> Words\n> - one\n> - two\n\nAfter.\n\n> a\n> # b\n\nEnd.\n\n> x\n> ---\n\nLast.";
		const wrong: string[] = [];
		for (let end = 1; end <= text.length; end++) {
			flushSync(() => page.render(<AnswerMarkdown text={text.slice(0, end)} />));
			for (const one of differ()) wrong.push(`${JSON.stringify(text.slice(0, end).slice(-14))}: ${one}`);
		}
		assert.deepEqual(wrong.slice(0, 6), []);
	});
});
