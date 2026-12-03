import { statSync } from "fs";
import { suggestTextPushMessage } from "./Suggest";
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
 * import * as cli from "cli-kiss";
 *
 * cli.typeString("greeting").decoder("hello"); // → "hello"
 * cli.typeString("greeting").decoder(""); // → ""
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
 * import * as cli from "cli-kiss";
 *
 * cli.typeBoolean("flag").decoder("true"); // → true
 * cli.typeBoolean("flag").decoder("yes"); // → true
 * cli.typeBoolean("flag").decoder("Y"); // → true
 * cli.typeBoolean("flag").decoder("FALSE"); // → false
 * cli.typeBoolean("flag").decoder("NO"); // → false
 * cli.typeBoolean("flag").decoder("n"); // → false
 * cli.typeBoolean("flag").decoder("maybe"); // throws
 * ```
 */
export function typeBoolean(name?: string): Type<boolean> {
  return {
    content: name ?? "boolean",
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
 * import * as cli from "cli-kiss";
 *
 * cli.typeNumber("my-number").decoder("3.14"); // → 3.14
 * cli.typeNumber("my-number").decoder("-1"); // → -1
 * cli.typeNumber("my-number").decoder("hello"); // throws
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
 * import * as cli from "cli-kiss";
 *
 * cli.typeInteger("my-integer").decoder("42"); // → 42n
 * cli.typeInteger("my-integer").decoder("3.14"); // throws
 * cli.typeInteger("my-integer").decoder("abc"); // throws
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
 * import * as cli from "cli-kiss";
 *
 * cli.typeDatetime("start").decoder("2024-01-15"); // → Date
 * // → Date for January 15, 2024 at 13:45:30 UTC
 * cli.typeDatetime("start").decoder("2024-01-15T13:45:30Z");
 * cli.typeDatetime("start").decoder("not a date"); // throws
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
 * import * as cli from "cli-kiss";
 *
 * cli.typeUrl("my-url").decoder("https://example.com"); // → URL object
 * cli.typeUrl("my-url").decoder("not-a-url"); // throws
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
 * import * as cli from "cli-kiss";
 *
 * const typeInputFile = cli.typePath("input-file", {
 *   checkSyncExistAs: "file",
 * });
 * // Returns the path if it exists and is a file. Throws otherwise.
 * typeInputFile.decoder("data.txt");
 * typeInputFile.decoder("somedir"); // throws for a directory
 * ```
 */
export function typePath(
  name?: string,
  checks?: { checkSyncExistAs?: "file" | "directory" | "anything" },
): Type<string> {
  return {
    content: name ?? "path",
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
 * import * as cli from "cli-kiss";
 *
 * const typeEnv = cli.typeChoice("environment", ["dev", "staging", "prod"]);
 * typeEnv.decoder("prod"); // → "prod"
 * typeEnv.decoder("unknown"); // throws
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
    decoder(input: string) {
      const value = valueByNormalized.get(normalize(input));
      if (value !== undefined) {
        return value;
      }
      const errorText = new TypoText();
      errorText.push(new TypoString(`Unknown value: `));
      errorText.push(new TypoString(`"${input}"`, typoStyleQuote));
      errorText.push(new TypoString(`.`));
      suggestTextPushMessage(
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
 * @param mapper - Transforms `before`'s output to the final value; errors are
 *   wrapped with context.
 * @returns A {@link Type}`<After>`.
 *
 * @example
 * ```ts
 * import * as cli from "cli-kiss";
 *
 * const typePort = cli.typeMapped("port", cli.typeNumber(), (n) => {
 *   if (n < 1 || n > 65535) {
 *     throw new Error("Out of range");
 *   }
 *   return n;
 * });
 * typePort.decoder("8080"); // → 8080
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
 * Each element type decodes its corresponding part.
 * A wrong element count or a decode failure throws.
 *
 * @typeParam Elements - Tuple of decoded value types (inferred from
 *   `elementTypes`).
 *
 * @param elementTypes - One {@link Type} per tuple element, in order.
 * @param separator - Delimiter (default `","`).
 * @returns A {@link Type}`<Elements>`.
 *
 * @example
 * ```ts
 * import * as cli from "cli-kiss";
 *
 * const typePoint = cli.typeTuple([cli.typeNumber("x"), cli.typeNumber("y")]);
 * typePoint.decoder("3.14,2.71"); // → [3.14, 2.71]
 * typePoint.decoder("1"); // throws
 * typePoint.decoder("1,2,3"); // throws
 * typePoint.decoder("x,2"); // throws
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
 * Note: splitting an empty string yields one empty element — use
 * {@link optionRepeatable} for an empty array by default.
 *
 * @typeParam Value - Element type produced by `elementType.decoder`.
 *
 * @param elementType - Decoder applied to each element.
 * @param separator - Delimiter (default `","`).
 * @returns A {@link Type}`<Array<Value>>`.
 *
 * @example
 * ```ts
 * import * as cli from "cli-kiss";
 *
 * const typeNumbers = cli.typeList(cli.typeNumber("v"));
 * typeNumbers.decoder("1,2,3"); // → [1, 2, 3]
 * typeNumbers.decoder("1,x,3"); // throws
 * const typePaths = cli.typeList(cli.typePath(), ":");
 * typePaths.decoder("/bin:/usr"); // → ["/bin", "/usr"]
 * typePaths.decoder("/usr/bin"); // → ["/usr/bin"]
 * typePaths.decoder(""); // → throws
 * ```
 */
export function typeList<Value>(
  elementType: Type<Value>,
  separator: string = ",",
): Type<Array<Value>> {
  return {
    content: `${elementType.content}[${separator}${elementType.content}]...`,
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
