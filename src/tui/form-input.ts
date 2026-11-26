/** Pure single-line form editing; caret offsets count graphemes, never UTF-16 halves. */
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const graphemes = (value: string): string[] => Array.from(segmenter.segment(value), part => part.segment);
const MAX_INPUT_LENGTH = 16_384;

export interface FormInput { draft: string; caret?: number }
export type FormEdit =
  | { type: "formType"; text: string }
  | { type: "formBackspace" }
  | { type: "formDelete" }
  | { type: "formMove"; direction: "left" | "right" | "home" | "end" };

export function editForm(input: FormInput, event: FormEdit, secret: boolean): FormInput {
  const parts = graphemes(input.draft);
  const caret = Math.max(0, Math.min(input.caret ?? parts.length, parts.length));
  if (event.type === "formMove") return { draft: input.draft, caret: event.direction === "home" ? 0 : event.direction === "end" ? parts.length : Math.max(0, Math.min(parts.length, caret + (event.direction === "left" ? -1 : 1))) };
  if (event.type === "formBackspace") {
    if (caret) parts.splice(caret - 1, 1);
    return { draft: parts.join(""), caret: Math.max(0, caret - 1) };
  }
  if (event.type === "formDelete") {
    parts.splice(caret, 1);
    return { draft: parts.join(""), caret };
  }
  // Refuse terminal controls for every field; only token fields reject spaces.
  const clean = event.text.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  const inserted: string[] = [];
  let remaining = Math.max(0, MAX_INPUT_LENGTH - input.draft.length);
  for (const part of graphemes(secret ? clean.replace(/\s/gu, "") : clean)) {
    if (part.length > remaining) break;
    inserted.push(part);
    remaining -= part.length;
  }
  parts.splice(caret, 0, ...inserted);
  // Re-segment after insertion: a combining mark can join the previous grapheme.
  const prefix = parts.slice(0, caret + inserted.length).join("");
  return { draft: parts.join(""), caret: graphemes(prefix).length };
}
