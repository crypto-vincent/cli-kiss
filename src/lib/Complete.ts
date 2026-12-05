import type { Command } from "./Command";
import {
  ReaderArgs,
  ReaderCompletionState,
  ReaderOptionLongSpec,
} from "./Reader";

export function complete<Context, Result>(
  command: Command<Context, Result>,
  {
    before,
    partial,
    after,
  }: { before: readonly string[]; partial: string; after?: readonly string[] },
): string[] {
  return completeWithReader(
    command,
    new ReaderArgs(before, true),
    partial,
    after,
  );
}

export function completeWithReader<Context, Result>(
  command: Command<Context, Result>,
  reader: ReaderArgs,
  partial: string,
  after: readonly string[] = [],
): string[] {
  command.consumeAndMakeDecoder(reader);
  reader.consumeOptionsAfterCursor(after);
  return [...new Set(completeAtCursor(reader.completionState(), partial))];
}

function completeAtCursor(
  state: ReaderCompletionState,
  partial: string,
): string[] {
  const { pendingOption, positional, optionsEnded, longOptions, shortOptions } =
    state;
  if (pendingOption !== undefined) {
    return partial.startsWith("-")
      ? []
      : (pendingOption?.candidates?.(partial) ?? []);
  }
  if (optionsEnded || !partial.startsWith("-")) {
    const candidates = positional?.(partial) ?? [];
    return optionsEnded || partial !== ""
      ? candidates
      : [
          ...candidates,
          ...completeOptionNames(longOptions, ""),
          ...completeOptionNames(shortOptions, ""),
        ];
  }
  if (partial.startsWith("--")) {
    const equals = partial.indexOf("=");
    if (equals < 0) return completeOptionNames(longOptions, partial);
    const option = longOptions.get(partial.slice(0, equals));
    return completeOptionValue(option?.spec, partial, equals + 1);
  }
  return completeShortOptions(state, partial);
}

function completeShortOptions(
  state: ReaderCompletionState,
  partial: string,
): string[] {
  const candidates = [
    ...completeOptionNames(state.longOptions, partial),
    ...completeOptionNames(state.shortOptions, partial),
  ];
  const used = new Set<NonNullable<ReaderOptionLongSpec["completion"]>>();
  let start = 1;
  for (const [{ spec }, end, valueStart] of state.shortOptionsIn(partial)) {
    if (valueStart !== undefined)
      return completeOptionValue(spec, partial, valueStart);
    if (spec.completion && !spec.completion.available()) return [];
    if (spec.nextGuard({ inlined: null, separated: [] }, undefined)) break;
    if (spec.completion) used.add(spec.completion);
    start = end;
  }
  if (start === 1) return candidates;

  const prefix = partial.slice(0, start);
  const names = completeOptionNames(
    state.shortOptions,
    `-${partial.slice(start)}`,
    used,
  );
  return [...candidates, ...names.map((name) => prefix + name.slice(1))];
}

function completeOptionNames(
  options: ReaderCompletionState["longOptions"],
  partial: string,
  used?: ReadonlySet<NonNullable<ReaderOptionLongSpec["completion"]>>,
): string[] {
  const names: string[] = [];
  for (const [
    name,
    {
      spec: { completion },
    },
  ] of options) {
    if (
      name.startsWith(partial) &&
      (!completion || (!used?.has(completion) && completion.available()))
    ) {
      names.push(name);
    }
  }
  return names;
}

function completeOptionValue(
  spec: ReaderOptionLongSpec | undefined,
  partial: string,
  start: number,
): string[] {
  const completion = spec?.completion;
  if (!completion?.available()) return [];
  const prefix = partial.slice(0, start);
  return (completion.candidates?.(partial.slice(start)) ?? []).map(
    (value) => prefix + value,
  );
}

/** Reads the current shell command around the cursor without evaluating it. */
export function completionInput(
  line: string,
  cursor: number,
):
  | { before: string[]; partial: string; end: number; after: string[] }
  | undefined {
  const before: string[] = [];
  const after: string[] = [];
  let words = before;
  let partial = "";
  let quote = "";
  let started = false;
  let escaped = false;
  let offset = 0;
  let end: number | undefined;
  let partialAtCursor: string | undefined;
  for (const char of line) {
    const whitespace = " \t\n".includes(char);
    const separator = "|;&()".includes(char);
    if (offset >= cursor && end === undefined) {
      partialAtCursor ??= partial;
      if (!started || (!escaped && !quote && (whitespace || separator))) {
        end = offset;
        words = after;
        partial = "";
        started = false;
      }
    }
    offset += char.length;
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
    } else if (whitespace) {
      if (started) words.push(partial);
      partial = "";
      started = false;
    } else if (separator) {
      if (end !== undefined) break;
      before.length = 0;
      partial = "";
      started = false;
    } else {
      partial += char;
      started = true;
    }
  }
  if (before.length === 0) return undefined;
  if (end !== undefined && started) after.push(partial);
  return {
    before: before.slice(1),
    partial: partialAtCursor ?? partial,
    end: end ?? offset,
    after,
  };
}
