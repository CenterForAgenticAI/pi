// Prose's spacing without a scope (`src/web/prose-rules.ts`) on what Elanor's Markdown draws: the same margins as by
// Elanor's own rules. The transcript's answers: `plugins/transcript/test/prose-rules.test.tsx`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { flushSync } from "react-dom";
import { bothRules, PAIRS } from "./prose-margins.tsx";

describe("Prose's spacing without a scope, in drawn Markdown", () => {
	it("is Elanor's", async (t) => {
		const { page, differ } = await bothRules(t);
		flushSync(() => page.render(PAIRS.map((text) => <Markdown key={text} text={text} />)));
		assert.deepEqual([...new Set(differ())], []);
	});
});
