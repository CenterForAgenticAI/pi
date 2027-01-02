// An answer's code block. Each colored word is an element, and an hour's answers hold tens of thousands of them:
// whatever makes the browser style the whole page anew (Safari does when memory runs short) then took over a second. So
// React draws the code plain, and `code-ahead.ts` colors what the reader can get to, before it shows. Colors change no
// size: nothing moves as they come and go.

import { type MarkdownCodeBlockProps, useMarkdownBlockOpen } from "@earendil-works/elanor-markdown/react";
import { CodeSnippet, CopyButton } from "@earendil-works/elanor-react";
import { use, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./answer-code.module.css";
import { CodeTokenizerContext, colorAhead, PIECE_LINES } from "./code-ahead.ts";
import { GrowingCode } from "./code-growing.ts";
import { LayeredRowsContext } from "./list/layered-rows.ts";

/** How many code blocks in pieces each row has. */
const splitBlocks = new WeakMap<Element, number>();
/** The rows whose count changed in this commit. */
const counted = new Set<Element>();

/**
 * Counts `by` more such blocks in `row`, which says so itself once the commit is through, before it paints: the messages
 * drawn in the same commit read their heights, and each write between two has the page laid out once more.
 */
function countSplit(row: Element, by: 1 | -1): void {
	splitBlocks.set(row, (splitBlocks.get(row) ?? 0) + by);
	if (counted.size === 0)
		queueMicrotask(() => {
			for (const each of counted) each.toggleAttribute("data-split-code", splitBlocks.get(each)! > 0);
			counted.clear();
		});
	counted.add(row);
}

/** Elanor's `CodeBlock`, colored ahead of the reader, and as it is written. */
export function AnswerCodeBlock({ code, language }: MarkdownCodeBlockProps) {
	const growing = useMarkdownBlockOpen();
	const tokenizer = use(CodeTokenizerContext);
	const root = useRef<HTMLDivElement>(null);
	const pieces = useMemo(() => piecesOf(code), [code]);
	const split = use(LayeredRowsContext) !== undefined && pieces.length > 1;
	// A row can have several such blocks. Its layer stays until the last goes, including as
	// parts of a long answer give up their elements far from the reader.
	useLayoutEffect(() => {
		const row = split ? root.current!.closest("[data-row-key]") : null;
		if (row === null) return;
		countSplit(row, 1);
		return () => countSplit(row, -1);
	}, [split]);
	// A code this saw being written keeps what was written into its pieces: React draws them empty from then on.
	const [grows, setGrows] = useState(false);
	if (growing && !grows && language !== null && tokenizer !== undefined) setGrows(true);
	const name = language?.toLowerCase();
	const grown = useRef<{ readonly language: string; readonly code: GrowingCode }>(undefined);
	// A layout effect: what came in this frame, or settled in view, is colored before it paints.
	useLayoutEffect(() => {
		if (name === undefined || tokenizer === undefined) return;
		if (!grows) return colorAhead(root.current!, pieces, name, tokenizer);
		// Its name is written too: `t` comes before `ts`.
		if (grown.current?.language !== name) {
			grown.current?.code.end();
			grown.current = { language: name, code: new GrowingCode(root.current!, name, tokenizer) };
		}
		const written = grown.current.code;
		written.write(code);
		return growing ? undefined : colorAhead(root.current!, pieces, name, tokenizer, written.end());
	}, [grows, growing, code, pieces, name, tokenizer]);
	useLayoutEffect(() => () => void grown.current?.code.end(), []);
	return (
		<CodeSnippet
			actions={<CopyButton value={code} />}
			className={styles.block}
			data-reveal="with-next"
			data-split-code={split ? "" : undefined}
			fade
			ref={root}
		>
			{pieces.map((text, index) => (
				// Its colors aren't React's, which writes a changed text over whatever is in there.
				// biome-ignore lint/suspicious/noArrayIndexKey: lines never move.
				<span className={styles.piece} data-code-piece="" key={index}>
					{grows ? undefined : text}
				</span>
			))}
		</CodeSnippet>
	);
}

/** `code` in pieces of `PIECE_LINES` lines, each with the line break after it: together they read as the code. */
function piecesOf(code: string): string[] {
	const pieces: string[] = [];
	let from = 0;
	let lines = 0;
	for (let at = code.indexOf("\n"); at !== -1; at = code.indexOf("\n", at + 1)) {
		lines++;
		if (lines % PIECE_LINES !== 0) continue;
		pieces.push(code.slice(from, at + 1));
		from = at + 1;
	}
	pieces.push(code.slice(from));
	return pieces;
}
