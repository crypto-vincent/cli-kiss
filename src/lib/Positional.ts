import { ReaderPositionals } from "./Reader";
import { Type } from "./Type";
import {
  TypoError,
  TypoString,
  typoStyleRegularWeaker,
  typoStyleUserInput,
  TypoText,
} from "./Typo";
import { UsagePositional } from "./Usage";

/**
 * A positional argument. Created with {@link positionalRequired}, {@link positionalOptional},
 * or {@link positionalVariadics}.
 *
 * @typeParam Value - Decoded value type.
 */
export type Positional<Value> = {
  /**
   * Returns metadata for the `Positionals:` section.
   */
  generateUsage(): UsagePositional;
  /**
   * Consumes the next positional token from `readerPositionals`.
   * Returns a decoder that produces the final value.
   */
  consumeAndMakeDecoder(
    readerPositionals: ReaderPositionals,
  ): PositionalDecoder<Value>;
};

/**
 * Produced by {@link Positional.consumeAndMakeDecoder}.
 *
 * @typeParam Value - Decoded value type.
 */
export type PositionalDecoder<Value> = {
  /**
   * Returns the decoded positional value.
   *
   * @throws if decoding failed.
   */
  decodeValue(): Value;
};

/**
 * Creates a required positional — missing token throws.
 *
 * Syntax: `<type>`, e.g. `<NAME>`.
 * Parsing logic:
 * - "token" → decoded with `type.decoder("token")`
 * - token missing → throws
 *
 * @typeParam Value - Type produced by the decoder.
 *
 * @param definition.description - Help text.
 * @param definition.hint - Short note shown in parentheses.
 * @param definition.type - Decoder for the raw token.
 * @param definition.missing - Message shown when the token is missing.
 * @returns A {@link Positional}`<Value>`.
 *
 * @example
 * ```ts
 * const namePositional = positionalRequired({
 *   type: type("name"),
 *   description: "The name to greet",
 * });
 * ```
 */
export function positionalRequired<Value>(definition: {
  description?: string;
  hint?: string;
  type: Type<Value>;
}): Positional<Value> {
  const { description, hint, type } = definition;
  const label = `<${type.content}>`;
  return {
    generateUsage() {
      return { description, hint, label };
    },
    consumeAndMakeDecoder(readerPositionals: ReaderPositionals) {
      const positional = readerPositionals.consumePositional();
      if (positional === undefined) {
        readerPositionals.setPositionalCompletion?.(type.completion);
        const errorText = makeErrorTextLabel("Missing argument", label);
        if (description !== undefined) {
          errorText.push(
            new TypoString(`: `),
            new TypoString(`${description}`),
          );
        }
        if (hint !== undefined) {
          errorText.push(
            new TypoString(` `),
            new TypoString(`(${hint})`, typoStyleRegularWeaker),
          );
        }
        throw new TypoError(errorText);
      }
      return {
        decodeValue() {
          return decodeValue(label, definition.type, positional);
        },
      };
    },
  };
}

/**
 * Creates an optional positional — absent token falls back to `default()`.
 *
 * Syntax: `[type]`, e.g. `[NAME]`.
 * Parsing logic:
 * - "token" → decoded with `type.decoder("token")`
 * - token missing → `default()`
 *
 * @typeParam Value - Type produced by the decoder (or the default).
 *
 * @param definition.description - Help text.
 * @param definition.hint - Short note shown in parentheses.
 * @param definition.type - Decoder for the raw token.
 * @param definition.default - Value when absent. Throw to make it required.
 * @returns A {@link Positional}`<Value>`.
 *
 * @example
 * ```ts
 * const greeteePositional = positionalOptional({
 *   type: type("name"),
 *   description: "Name to greet",
 *   hint: "Defaults to \"world\"",
 *   default: () => "world",
 * });
 * ```
 */
export function positionalOptional<Value>(definition: {
  description?: string;
  hint?: string;
  type: Type<Value>;
  default: () => Value;
}): Positional<Value> {
  const { description, hint, type } = definition;
  const label = `[${type.content}]`;
  return {
    generateUsage() {
      return { description, hint, label };
    },
    consumeAndMakeDecoder(readerPositionals: ReaderPositionals) {
      const positional = readerPositionals.consumePositional();
      if (positional === undefined) {
        readerPositionals.setPositionalCompletion?.(type.completion);
      }
      return {
        decodeValue() {
          if (positional === undefined) {
            try {
              return definition.default();
            } catch (error) {
              const errorText = makeErrorTextLabel(
                "Failed to get default value",
                label,
              );
              errorText.push(new TypoString("."));
              throw new TypoError(errorText, error);
            }
          }
          return decodeValue(label, definition.type, positional);
        },
      };
    },
  };
}

/**
 * Creates a variadic positional that collects zero or more remaining tokens into an array.
 * Optionally stops at `endDelimiter` (consumed, not included).
 *
 * Syntax: `[type]...`, e.g. `[NAME]...`.
 * Parsing logic:
 * - "a b ..." → decoded with `[type.decoder("a")`, `type.decoder("b"), ...]``
 * - token missing → stops collection
 * - endDelimiter encountered → stops collection
 *
 * @typeParam Value - Type produced by the decoder for each token.
 *
 * @param definition.endDelimiter - Sentinel token that stops collection (consumed, not included).
 * @param definition.description - Help text.
 * @param definition.hint - Short note shown in parentheses.
 * @param definition.type - Decoder applied to each token.
 * @returns A {@link Positional}`<Array<Value>>`.
 *
 * @example
 * ```ts
 * const filesPositional = positionalVariadics({
 *   type: typePath(),
 *   description: "Files to process",
 * });
 * ```
 */
export function positionalVariadics<Value>(definition: {
  endDelimiter?: string;
  description?: string;
  hint?: string;
  type: Type<Value>;
}): Positional<Array<Value>> {
  const { description, hint, type } = definition;
  const labelSingle = `[${type.content}]`;
  const labelMultiple =
    `${labelSingle}...` +
    (definition.endDelimiter ? ` ["${definition.endDelimiter}"]` : "");
  return {
    generateUsage() {
      return { description, hint, label: labelMultiple };
    },
    consumeAndMakeDecoder(readerPositionals: ReaderPositionals) {
      const positionals = new Array<string>();
      while (true) {
        const positional = readerPositionals.consumePositional();
        if (positional === undefined) {
          readerPositionals.setPositionalCompletion?.((partial) => [
            ...(type.completion?.(partial) ?? []),
            ...(definition.endDelimiter?.startsWith(partial)
              ? [definition.endDelimiter]
              : []),
          ]);
        }
        if (
          positional === undefined ||
          positional === definition.endDelimiter
        ) {
          break;
        }
        positionals.push(positional);
      }
      return {
        decodeValue() {
          return positionals.map((positional) =>
            decodeValue(labelSingle, definition.type, positional),
          );
        },
      };
    },
  };
}

function decodeValue<Value>(
  label: string,
  type: Type<Value>,
  input: string,
): Value {
  return TypoError.tryWithContext(
    () => type.decoder(input),
    () => new TypoText(new TypoString(label, typoStyleUserInput)),
  );
}

function makeErrorTextLabel(message: string, label: string): TypoText {
  const errorText = new TypoText();
  errorText.push(new TypoString(`${message}: `));
  errorText.push(new TypoString(label, typoStyleUserInput));
  return errorText;
}
