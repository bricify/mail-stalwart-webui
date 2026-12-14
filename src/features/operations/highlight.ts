// SPDX-License-Identifier: AGPL-3.0-only
export interface HighlightSegment {
  text: string;
  matched: boolean;
}

/** Literal Unicode-aware matching preserves original UTF-16 offsets and never interprets query syntax. */
export function highlightSegments(
  text: string,
  query: string,
  limit = 500,
): { segments: HighlightSegment[]; matches: number; limited: boolean } {
  const term = query.trim();
  if (!term || !text) return { segments: [{ text, matched: false }], matches: 0, limited: false };
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const segments: HighlightSegment[] = [];
  let position = 0;
  let matches = 0;
  let limited = false;
  for (const match of text.matchAll(pattern)) {
    if (matches >= limit) {
      limited = true;
      break;
    }
    if (match.index > position) segments.push({ text: text.slice(position, match.index), matched: false });
    segments.push({ text: match[0], matched: true });
    position = match.index + match[0].length;
    matches++;
  }
  if (position < text.length || !segments.length) segments.push({ text: text.slice(position), matched: false });
  return { segments, matches, limited };
}
