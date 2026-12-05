import { readdirSync, statSync } from "fs";
import { sep } from "path";
import { suggestHintMessage } from "./Suggest";
import {
  TypoError,
  TypoString,
  typoStyleLogic,
  typoStyleQuote,
  TypoText,
} from "./Typo";

/**
 * Decodes a raw CLI string into a typed value.
 * A pair of a human-readable `content` name and a `decoder` function.
 *
 * Primitive Types:
 * - {@link typeString}
 * - {@link typeBoolean}
 * - {@link typeNumber},
 * - {@link typeInteger}
 * - {@link typeDatetime}
 * - {@link typeUrl}
 * - {@link typePath}
 * - {@link typeChoice}
 *
 * Composed Types:
 * - {@link typeMapped}
 * - {@link typeTuple}
 * - {@link typeList}
 *
 * @typeParam Value - Type produced by the decoder.
 */
export type Type<Value> = {
  /**
   * Human-readable name shown in help and errors (e.g. `"name"`, `"context"`).
   */
  content: string; // TODO - add an enforcement mechanism for casing ?
  /**
   * Provides completion suggestions based on the current partial input.
   *
   * @param partial - Current partial input string.
   * @returns An array of suggested completions.
   */
  completion?: ((partial: string) => Array<string>) | undefined;
  /**
   * Decodes a raw CLI string into `Value`.
   *
   * @param input - Raw string from the command line.
   * @returns The decoded value.
   * @throws on invalid input.
   */
  decoder(input: string): Value;
};

/**
 * A named type that accepts any string as input.
 * @param name - Name shown in help and errors (e.g. `"my-value"`).
 * @example
 * ```ts
 * typeString("greeting").decoder("hello") // → "hello"
 * typeString("greeting").decoder("")      // → ""
 * ```
 */
export function typeString(name?: string): Type<string> {
  return {
    content: name ?? "string",
    decoder: (input: string) => input,
  };
}

/**
 * Decodes a string to `boolean` (case-insensitive).
 * Used by {@link optionFlag} for `--flag=<value>`.
 *
 * @example
 * ```ts
 * typeBoolean("flag").decoder("true")  // → true
 * typeBoolean("flag").decoder("yes")   // → true
 * typeBoolean("flag").decoder("Y")     // → true
 * typeBoolean("flag").decoder("FALSE") // → false
 * typeBoolean("flag").decoder("NO")    // → false
 * typeBoolean("flag").decoder("n")     // → false
 * typeBoolean("flag").decoder("maybe") // throws
 * ```
 */
export function typeBoolean(name?: string): Type<boolean> {
  return {
    content: name ?? "boolean",
    completion(partial: string) {
      return [
        ...[...typeBooleanValuesTrue].filter((value) =>
          value.startsWith(partial.toLowerCase()),
        ),
        ...[...typeBooleanValuesFalse].filter((value) =>
          value.startsWith(partial.toLowerCase()),
        ),
      ];
    },
    decoder(input: string) {
      const lowerInput = input.toLowerCase();
      if (typeBooleanValuesTrue.has(lowerInput)) {
        return true;
      }
      if (typeBooleanValuesFalse.has(lowerInput)) {
        return false;
      }
      throwInvalidValue("a boolean", input);
    },
  };
}

/**
 * Parses a string to `number` via `Number()`; `NaN` throws.
 *
 * @example
 * ```ts
 * typeNumber("my-number").decoder("3.14")  // → 3.14
 * typeNumber("my-number").decoder("-1")    // → -1
 * typeNumber("my-number").decoder("hello") // throws
 * ```
 */
export function typeNumber(name?: string): Type<number> {
  return {
    content: name ?? "number",
    decoder(input: string) {
      try {
        const parsed = Number(input);
        if (isNaN(parsed)) {
          throw new Error();
        }
        return parsed;
      } catch {
        throwInvalidValue("a number", input);
      }
    },
  };
}

/**
 * Parses an integer string to `bigint` via `BigInt()`.
 * Floats and non-numeric strings throws.
 *
 * @example
 * ```ts
 * typeInteger("my-integer").decoder("42")   // → 42n
 * typeInteger("my-integer").decoder("3.14") // throws
 * typeInteger("my-integer").decoder("abc")  // throws
 * ```
 */
export function typeInteger(name?: string): Type<bigint> {
  return {
    content: name ?? "integer",
    decoder(input: string) {
      try {
        return BigInt(input);
      } catch {
        throwInvalidValue("an integer", input);
      }
    },
  };
}

/**
 * Parses a date/time string via `Date.parse`.
 * Accepts any format supported by `Date.parse`, including ISO 8601.
 *
 * @example
 * ```ts
 * typeDatetime("start").decoder("2024-01-15") // → Date object for 2024-01-15
 * typeDatetime("start").decoder("2024-01-15T13:45:30Z") // → Date object for 2024-01-15 13:45:30 UTC
 * typeDatetime("start").decoder("not a date") // throws
 * ```
 */
export function typeDatetime(name?: string): Type<Date> {
  return {
    content: name ?? "datetime",
    decoder(input: string) {
      try {
        const timestampMs = Date.parse(input);
        if (isNaN(timestampMs)) {
          throw new Error();
        }
        return new Date(timestampMs);
      } catch {
        throwInvalidValue("a valid ISO_8601 datetime", input);
      }
    },
  };
}

/**
 * Parses an absolute URL string to a `URL` object.
 * Relative or malformed URLs throws.
 *
 * @example
 * ```ts
 * typeUrl("my-url").decoder("https://example.com") // → URL { href: "https://example.com/", ... }
 * typeUrl("my-url").decoder("not-a-url")           // throws
 * ```
 */
export function typeUrl(name?: string): Type<URL> {
  return {
    content: name ?? "url",
    decoder(input: string) {
      try {
        return new URL(input);
      } catch {
        throwInvalidValue("an URL", input);
      }
    },
  };
}

/**
 * Creates a {@link Type} for filesystem paths with optional existence checks.
 *
 * @param checks - Optional checks for path existence and type (file/directory).
 * @returns A {@link Type}`<string>` representing the path.
 *
 * @example
 * ```ts
 * const typeInputFile = typePath("input-file", { checkSyncExistAs: "file" });
 * typeInputFile.decoder("data.txt"); // → "data.txt" if it exists and is a file, otherwise throws
 * typeInputFile.decoder("somedir");  // throws if "somedir" exists and is a directory
 * ```
 */
export function typePath(
  name?: string,
  checks?: { checkSyncExistAs?: "file" | "directory" | "anything" },
): Type<string> {
  return {
    content: name ?? "path",
    completion(partial: string) {
      const lastSeparator = Math.max(
        partial.lastIndexOf("/"),
        sep === "\\" ? partial.lastIndexOf(sep) : -1,
      );
      const directory = partial.slice(0, lastSeparator + 1);
      const prefix = partial.slice(lastSeparator + 1);
      try {
        return readdirSync(directory || ".", { withFileTypes: true }).flatMap(
          (entry) => {
            if (
              !entry.name.startsWith(prefix) ||
              (entry.name.startsWith(".") && !prefix.startsWith("."))
            ) {
              return [];
            }
            const path = directory + entry.name;
            let kind: Pick<typeof entry, "isDirectory" | "isFile"> = entry;
            if (entry.isSymbolicLink()) {
              try {
                kind = statSync(path);
              } catch {
                return checks?.checkSyncExistAs ? [] : [path];
              }
            }
            if (kind.isDirectory())
              return [path + (partial[lastSeparator] ?? sep)];
            if (checks?.checkSyncExistAs === "directory") return [];
            return checks?.checkSyncExistAs === "file" && !kind.isFile()
              ? []
              : [path];
          },
        );
      } catch {
        return [];
      }
    },
    decoder(input: string) {
      if (input.length === 0) {
        throw new Error(`Path cannot be empty`);
      }
      if (input.includes("\0")) {
        throw new Error(`Path cannot contain null characters`);
      }
      if (checks?.checkSyncExistAs !== undefined) {
        function safeStatSync(path: string) {
          try {
            return statSync(path);
          } catch (error) {
            throw new TypoError(
              new TypoText(
                new TypoString(`Path does not exist: `),
                new TypoString(`"${path}"`, typoStyleQuote),
              ),
              error,
            );
          }
        }
        const stats = safeStatSync(input);
        const preview = stats.isDirectory()
          ? "directory"
          : stats.isFile()
            ? "file"
            : "unknown";
        if (checks.checkSyncExistAs === "file" && !stats.isFile()) {
          throw new TypoError(
            new TypoText(
              new TypoString(`Expected a file but found: ${preview}: `),
              new TypoString(`"${input}"`, typoStyleQuote),
            ),
          );
        }
        if (checks.checkSyncExistAs === "directory" && !stats.isDirectory()) {
          throw new TypoError(
            new TypoText(
              new TypoString(`Expected a directory but found: ${preview}: `),
              new TypoString(`"${input}"`, typoStyleQuote),
            ),
          );
        }
      }
      return input;
    },
  };
}

/**
 * Creates a {@link Type}`<string>` that only accepts a fixed set of values.
 *
 * @param name - Name shown in help and errors.
 * @param values - Ordered list of accepted values.
 * @returns A {@link Type}`<string>`.
 *
 * @example
 * ```ts
 * const typeEnv = typeChoice("environment", ["dev", "staging", "prod"]);
 * typeEnv.decoder("prod")    // → "prod"
 * typeEnv.decoder("unknown") // throws
 * ```
 */
export function typeChoice<const Value extends string>(
  name: string,
  values: Array<Value>,
  caseSensitive: boolean = true,
): Type<Value> {
  if (values.length === 0) {
    throw new Error("At least one value is required");
  }
  const normalize = caseSensitive
    ? (input: string) => input
    : (input: string) => input.toLowerCase();
  const valueByNormalized = new Map(
    values.map((value) => [normalize(value), value]),
  );
  return {
    content: name,
    completion(partial: string) {
      const normalizedPartial = normalize(partial);
      return values.filter((value) =>
        normalize(value).startsWith(normalizedPartial),
      );
    },
    decoder(input: string) {
      const value = valueByNormalized.get(normalize(input));
      if (value !== undefined) {
        return value;
      }
      const errorText = new TypoText();
      errorText.push(new TypoString(`Unknown value: `));
      errorText.push(new TypoString(`"${input}"`, typoStyleQuote));
      errorText.push(new TypoString(`.`));
      suggestHintMessage(
        errorText,
        input,
        values.map((value) => ({
          reference: value,
          hint: new TypoString(`"${value}"`, typoStyleQuote),
        })),
      );
      throw new TypoError(errorText);
    },
  };
}

/**
 * Chains `before`'s decoder with an `after` transformation.
 * `before` errors are prefixed with `"from: <content>"` for traceability.
 *
 * @typeParam Before - Intermediate type from `before.decoder`.
 * @typeParam After - Final type from `after.decoder`.
 *
 * @param name - Name shown in help and errors (e.g. `"my-value"`).
 * @param before - Base type to decode the raw string.
 * @param mapper - Transforms `before`'s output to the final value; errors are wrapped with context.
 * @returns A {@link Type}`<After>`.
 *
 * @example
 * ```ts
 * const typePort = typeMapped("port", typeNumber(), (n) => {
 *   if (n < 1 || n > 65535) {
 *     throw new Error("Out of range");
 *   }
 *   return n;
 * });
 * typePort.decoder("8080");  // → 8080
 * typePort.decoder("70000"); // throws
 * ```
 */
export function typeMapped<Before, After>(
  name: string,
  before: Type<Before>,
  mapper: (value: Before) => After,
): Type<After> {
  return {
    content: name,
    completion: before.completion,
    decoder: (input: string) => {
      return mapper(
        TypoError.tryWithContext(
          () => before.decoder(input),
          () =>
            new TypoText(
              new TypoString("from: "),
              new TypoString(before.content, typoStyleLogic),
            ),
        ),
      );
    },
  };
}

/**
 * Adds a name to a {@link Type} for clearer error messages and help text.
 *
 * @param name - Name to use for the type.
 * @param type - Base type to name.
 * @returns A {@link Type} with the given name.
 */
export function typeRenamed<Value>(
  type: Type<Value>,
  name: string,
): Type<Value> {
  return {
    content: name,
    completion: type.completion,
    decoder: (input: string) => {
      return TypoError.tryWithContext(
        () => type.decoder(input),
        () =>
          new TypoText(
            new TypoString("from: "),
            new TypoString(type.content, typoStyleLogic),
          ),
      );
    },
  };
}

/**
 * Splits a delimited string into a typed tuple.
 * Each part is decoded by the corresponding element type; wrong count or decode failure throws.
 *
 * @typeParam Elements - Tuple of decoded value types (inferred from `elementTypes`).
 *
 * @param elementTypes - One {@link Type} per tuple element, in order.
 * @param separator - Delimiter (default `","`).
 * @returns A {@link Type}`<Elements>`.
 *
 * @example
 * ```ts
 * const typePoint = typeTuple([typeNumber("x"), typeNumber("y")]);
 * typePoint.decoder("3.14,2.71") // → [3.14, 2.71]
 * typePoint.decoder("1")         // throws
 * typePoint.decoder("1,2,3")     // throws
 * typePoint.decoder("x,2")       // throws
 * ```
 */
export function typeTuple<const Elements extends Array<any>>(
  elementTypes: { [K in keyof Elements]: Type<Elements[K]> },
  separator: string = ",",
): Type<Elements> {
  return {
    content: elementTypes
      .map((elementType) => elementType.content)
      .join(separator),
    completion(partial: string) {
      if (!separator) return [];
      const parts = partial.split(separator);
      const prefix = parts.pop()!;
      const start = partial.slice(0, partial.length - prefix.length);
      const currentType = elementTypes[parts.length];
      const suffix = parts.length < elementTypes.length - 1 ? separator : "";
      return (currentType?.completion?.(prefix) ?? []).map(
        (value) => start + value + suffix,
      );
    },
    decoder(input: string) {
      const splits = input.split(separator, elementTypes.length);
      if (splits.length !== elementTypes.length) {
        throw new TypoError(
          new TypoText(
            new TypoString(`Found ${splits.length} splits: `),
            new TypoString(`Expected ${elementTypes.length} splits from: `),
            new TypoString(`"${input}"`, typoStyleQuote),
            new TypoString(`.`),
          ),
        );
      }
      return splits.map((split, index) => {
        const elementType = elementTypes[index]!;
        return TypoError.tryWithContext(
          () => elementType.decoder(split),
          () =>
            new TypoText(
              new TypoString(`at ${index}: `),
              new TypoString(elementType.content, typoStyleLogic),
            ),
        );
      }) as Elements;
    },
  };
}

/**
 * Splits a delimited string into a typed array.
 * Each part is decoded by `elementType`; failed decodes throws.
 * Note: splitting an empty string yields one empty element — prefer {@link optionRepeatable} for a zero-default.
 *
 * @typeParam Value - Element type produced by `elementType.decoder`.
 *
 * @param elementType - Decoder applied to each element.
 * @param separator - Delimiter (default `","`).
 * @returns A {@link Type}`<Array<Value>>`.
 *
 * @example
 * ```ts
 * const typeNumbers = typeList(typeNumber("v"));
 * typeNumbers.decoder("1,2,3")  // → [1, 2, 3]
 * typeNumbers.decoder("1,x,3")  // throws
 * const typePaths = typeList(typePath(), ":");
 * typePaths.decoder("/bin:/usr") // → ["/bin", "/usr"]
 * typePaths.decoder("/usr/bin")  // → ["/usr/bin"]
 * typePaths.decoder("")          // → throws
 * ```
 */
export function typeList<Value>(
  elementType: Type<Value>,
  separator: string = ",",
): Type<Array<Value>> {
  return {
    content: `${elementType.content}[${separator}${elementType.content}]...`,
    completion(partial: string) {
      if (!separator) return [];
      const start = partial.lastIndexOf(separator) + separator.length;
      const offset = partial.includes(separator) ? start : 0;
      return (elementType.completion?.(partial.slice(offset)) ?? []).map(
        (value) => partial.slice(0, offset) + value,
      );
    },
    decoder(input: string) {
      const splits = input.split(separator);
      return splits.map((split, index) =>
        TypoError.tryWithContext(
          () => elementType.decoder(split),
          () =>
            new TypoText(
              new TypoString(`at ${index}: `),
              new TypoString(elementType.content, typoStyleLogic),
            ),
        ),
      );
    },
  };
}

function throwInvalidValue(kind: string, input: string): never {
  throw new TypoError(
    new TypoText(
      new TypoString(`Not ${kind}: `),
      new TypoString(`"${input}"`, typoStyleQuote),
      new TypoString(`.`),
    ),
  );
}

const typeBooleanValuesTrue = new Set(["true", "yes", "on", "y"]);
const typeBooleanValuesFalse = new Set(["false", "no", "off", "n"]);
