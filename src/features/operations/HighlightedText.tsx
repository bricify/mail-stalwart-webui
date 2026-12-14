// SPDX-License-Identifier: AGPL-3.0-only
import { highlightSegments } from './highlight';
export function HighlightedText({ text, query }: { text: string; query: string }) {
  const result = highlightSegments(text, query);
  return (
    <>
      {result.segments.map((segment, index) =>
        segment.matched ? (
          <mark key={index} className="rounded-sm bg-warning-soft px-0.5 text-foreground ring-1 ring-warning/30">
            {segment.text}
          </mark>
        ) : (
          segment.text
        ),
      )}
      {result.limited && (
        <span className="mt-2 block text-xs text-muted-foreground">
          Only the first 500 matches are highlighted; all preview text remains visible.
        </span>
      )}
    </>
  );
}
