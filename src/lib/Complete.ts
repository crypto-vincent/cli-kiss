import type { Command } from "./Command";
import { ReaderArgs } from "./Reader";

export function complete<Context, Result>(
  command: Command<Context, Result>,
  { before, partial }: { before: readonly string[]; partial: string },
): string[] {
  return completeWithReader(command, new ReaderArgs(before, true), partial);
}

export function completeWithReader<Context, Result>(
  command: Command<Context, Result>,
  reader: ReaderArgs,
  partial: string,
): string[] {
  command.consumeAndMakeDecoder(reader);
  return [...new Set(reader.complete(partial))];
}

/** Reads the shell words up to the cursor without evaluating shell syntax. */
export function completionInput(
  line: string,
  cursor: number,
): { before: string[]; partial: string; end: number } | undefined {
  const before: string[] = [];
  let partial = "";
  let quote = "";
  let started = false;
  let escaped = false;
  let end = 0;
  let partialAtCursor: string | undefined;
  for (const char of line) {
    if (end >= cursor) {
      partialAtCursor ??= partial;
      if (!started || (!escaped && !quote && " \t\n|;&()".includes(char))) {
        break;
      }
    }
    end += char.length;
    if (escaped) {
      if (quote === '"' && !['"', "\\", "$", "`", "\n"].includes(char)) {
        partial += "\\";
      }
      if (char !== "\n") partial += char;
      escaped = false;
    } else if (quote === "'") {
      if (char === quote) quote = "";
      else partial += char;
    } else if (char === "\\") {
      escaped = true;
      started = true;
    } else if (quote) {
      if (char === quote) quote = "";
      else partial += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (" \t\n".includes(char)) {
      if (started) before.push(partial);
      partial = "";
      started = false;
    } else if ("|;&()".includes(char)) {
      before.length = 0;
      partial = "";
      started = false;
    } else {
      partial += char;
      started = true;
    }
  }
  if (before.length === 0) return undefined;
  return { before: before.slice(1), partial: partialAtCursor ?? partial, end };
}
