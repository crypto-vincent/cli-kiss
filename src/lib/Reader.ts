import { suggestHintMessage } from "./Suggest";
import {
  TypoError,
  TypoString,
  typoStyleConstants,
  typoStyleQuote,
  TypoText,
} from "./Typo";

/**
 * Represents the parsing specification for a long option
 */
export type ReaderOptionLongSpec = {
  key: string;
  nextGuard: ReaderOptionNextGuard;
  completion?: ReaderOptionCompletion;
};

/**
 * Represents the parsing specification for a short option
 */
export type ReaderOptionShortSpec = ReaderOptionLongSpec & {
  consumeGroupRestAsValue: boolean;
};

type ReaderOptionCompletion = {
  candidates?: ((partial: string) => string[]) | undefined;
  available(): boolean;
};

/**
 * Determines whether the next token is valid for a given option.
 */
export type ReaderOptionNextGuard = (
  value: ReaderOptionValue,
  next: string | undefined,
) => boolean;

/**
 * Represents the values parsed for an option.
 */
export type ReaderOptionValue = {
  inlined: string | null;
  separated: ReadonlyArray<string>;
};

/**
 * Returns the parsed values for a registered option.
 */
export type ReaderOptionGetter = () => ReadonlyArray<ReaderOptionValue>;

/**
 * Option registration/query interface. Subset of {@link ReaderArgs}.
 */
export type ReaderOptions = {
  registerOptionLong(longSpec: ReaderOptionLongSpec): ReaderOptionGetter;
  registerOptionShort(shortSpec: ReaderOptionShortSpec): ReaderOptionGetter;
};

/**
 * Positional consumption interface. Subset of {@link ReaderArgs}.
 */
export type ReaderPositionals = {
  setPositionalCompletion?(
    provider: ((partial: string) => string[]) | undefined,
  ): void;
  /**
   * Returns the next positional token, parsing intervening options as side-effects.
   *
   * @returns The next positional, or `undefined` when exhausted.
   * @throws on an unrecognised option.
   */
  consumePositional(): string | undefined;
};

/**
 * Core argument parser: converts raw CLI tokens into named options and positionals.
 * Options must be registered before {@link ReaderArgs.consumePositional} is called.
 *
 * Supported syntax: `--name`, `--name value`, `--name=value`,
 * `-n`, `-n value`, `-nvalue`, `-abc` (stacked), `--` (end-of-options).
 *
 * Created internally by {@link runAndExit}; exposed for advanced / custom runners.
 */
export class ReaderArgs {
  #completion: boolean;
  #pendingOption: ReaderOptionCompletion | null | undefined;
  #positionalCompletion: ((partial: string) => string[]) | null | undefined;

  setPositionalCompletion(
    provider: ((partial: string) => string[]) | undefined,
  ): void {
    if (this.#completion && this.#positionalCompletion === undefined) {
      this.#positionalCompletion = provider ?? null;
    }
  }

  complete(partial: string): string[] {
    if (this.#pendingOption !== undefined) {
      return partial.startsWith("-")
        ? []
        : (this.#pendingOption?.candidates?.(partial) ?? []);
    }
    const positional = this.#positionalCompletion;
    if (this.#parsedDouble) {
      return positional?.(partial) ?? [];
    }
    const longs = this.#optionLongContextByIdentifier;
    const shorts = this.#optionShortContextByIdentifier;
    const names = (options: typeof longs | typeof shorts, prefix: string) =>
      [...options]
        .filter(
          ([name, { spec }]) =>
            name.startsWith(prefix) && (spec.completion?.available() ?? true),
        )
        .map(([name]) => name);
    const values = (
      spec: Context<ReaderOptionLongSpec>["spec"],
      prefix: string,
    ) =>
      spec.completion?.available()
        ? (
            spec.completion.candidates?.(partial.slice(prefix.length)) ?? []
          ).map((value) => prefix + value)
        : [];
    if (partial.startsWith("--")) {
      const equals = partial.indexOf("=");
      if (equals < 0) return names(longs, partial);
      const option = longs.get(partial.slice(0, equals));
      return option ? values(option.spec, partial.slice(0, equals + 1)) : [];
    }
    if (partial.startsWith("-")) {
      const candidates = [...names(longs, partial), ...names(shorts, partial)];
      let start = 1;
      const used = new Set<ReaderOptionCompletion>();
      for (let end = 2; end <= partial.length; end++) {
        const option = shorts.get("-" + partial.slice(start, end));
        if (!option) continue;
        const { spec } = option;
        const rest = partial.slice(end);
        if (rest.startsWith("="))
          return values(spec, partial.slice(0, end + 1));
        if (rest && spec.consumeGroupRestAsValue)
          return values(spec, partial.slice(0, end));
        if (spec.nextGuard({ inlined: null, separated: [] }, undefined)) break;
        if (spec.completion) used.add(spec.completion);
        start = end;
      }
      if (start > 1) {
        for (const [name, { spec }] of shorts) {
          if (
            spec.completion &&
            (used.has(spec.completion) || !spec.completion.available())
          )
            continue;
          if (name.slice(1).startsWith(partial.slice(start))) {
            candidates.push(partial.slice(0, start) + name.slice(1));
          }
        }
      }
      return candidates;
    }
    const candidates = positional?.(partial) ?? [];
    return partial === ""
      ? [...candidates, ...names(longs, ""), ...names(shorts, "")]
      : candidates;
  }

  #tokens: ReadonlyArray<string>;
  #parsedIndex: number;
  #parsedDouble: boolean;
  #optionLongContextByIdentifier: Map<string, Context<ReaderOptionLongSpec>>;
  #optionShortContextByIdentifier: Map<string, Context<ReaderOptionShortSpec>>;

  /**
   * @param tokens - Raw CLI tokens (e.g. `process.argv.slice(2)`).
   */
  constructor(tokens: ReadonlyArray<string>, completion = false) {
    this.#completion = completion;
    this.#tokens = tokens;
    this.#parsedIndex = 0;
    this.#parsedDouble = false;
    this.#optionLongContextByIdentifier = new Map();
    this.#optionShortContextByIdentifier = new Map();
  }

  /**
   * Registers a long option and returns a getter for its parsed values.
   */
  registerOptionLong(longSpec: ReaderOptionLongSpec): ReaderOptionGetter {
    const identifier = `--${longSpec.key}`; // TODO - is this necessary ?
    if (!isValidOptionKey(longSpec.key)) {
      throw new Error(`Option identifier is invalid: ${identifier}.`);
    }
    if (this.#optionLongContextByIdentifier.has(identifier)) {
      throw new Error(`Option already registered: ${identifier}.`);
    }
    const values = new Array<ReaderOptionValue>();
    this.#optionLongContextByIdentifier.set(identifier, {
      identifier,
      spec: longSpec,
      values,
    });
    return () => values;
  }

  /**
   * Registers a short option and returns a getter for its parsed values.
   */
  registerOptionShort(shortSpec: ReaderOptionShortSpec): ReaderOptionGetter {
    const identifier = `-${shortSpec.key}`;
    if (!isValidOptionKey(shortSpec.key)) {
      throw new Error(`Option identifier is invalid: ${identifier}.`);
    }
    if (this.#optionShortContextByIdentifier.has(identifier)) {
      throw new Error(`Option already registered: ${identifier}.`);
    }
    for (let i = 0; i < identifier.length; i++) {
      const slicedIdentifier = identifier.slice(0, 1 + i);
      if (this.#optionShortContextByIdentifier.has(slicedIdentifier)) {
        throw new Error(
          `Option ${identifier} overlap with shorter option: ${slicedIdentifier}.`,
        );
      }
    }
    for (const otherIdentifier of this.#optionShortContextByIdentifier.keys()) {
      if (otherIdentifier.startsWith(identifier)) {
        throw new Error(
          `Option ${identifier} overlap with longer option: ${otherIdentifier}.`,
        );
      }
    }
    const values = new Array<ReaderOptionValue>();
    this.#optionShortContextByIdentifier.set(identifier, {
      identifier,
      spec: shortSpec,
      values,
    });
    return () => values;
  }

  /**
   * Returns the next positional token; parses intervening options as a side-effect.
   * All tokens after `--` are treated as positionals.
   *
   * @returns The next positional, or `undefined` when exhausted.
   * @throws on an unrecognised option.
   */
  consumePositional(): string | undefined {
    while (true) {
      const token = this.#consumeToken();
      if (token === undefined) {
        return undefined;
      }
      if (!this.#tryConsumeAsOption(token)) {
        return token;
      }
    }
  }

  #consumeToken(): string | undefined {
    const token = this.#tokens[this.#parsedIndex];
    if (token === undefined) {
      return undefined;
    }
    this.#parsedIndex++;
    if (!this.#parsedDouble) {
      if (token === "--") {
        this.#parsedDouble = true;
        return this.#consumeToken();
      }
    }
    return token;
  }

  #tryConsumeAsOption(token: string): boolean {
    if (this.#parsedDouble) {
      return false;
    }
    if (token.startsWith("--")) {
      const valueIndexStart = token.indexOf("=");
      if (valueIndexStart === -1) {
        this.#consumeOptionLong(token, null);
      } else {
        this.#consumeOptionLong(
          token.slice(0, valueIndexStart),
          token.slice(valueIndexStart + 1),
        );
      }
      return true;
    }
    if (token.startsWith("-")) {
      let shortIndexStart = 1;
      let shortIndexEnd = 2;
      while (shortIndexEnd <= token.length) {
        const identifier = `-${token.slice(shortIndexStart, shortIndexEnd)}`;
        const shortContext =
          this.#optionShortContextByIdentifier.get(identifier);
        if (shortContext !== undefined) {
          const tokenRest = token.slice(shortIndexEnd);
          if (this.#tryConsumeOptionShort(shortContext, tokenRest)) {
            return true;
          }
          shortIndexStart = shortIndexEnd;
        }
        shortIndexEnd++;
      }
      this.#throwUnknownOptionError(`-${token.slice(shortIndexStart)}`);
    }
    return false;
  }

  #consumeOptionLong(identifier: string, valueInlined: string | null): void {
    const longContext = this.#optionLongContextByIdentifier.get(identifier);
    if (longContext !== undefined) {
      return this.#consumeOptionValues(longContext, valueInlined);
    }
    this.#throwUnknownOptionError(identifier);
  }

  #tryConsumeOptionShort(
    shortContext: Context<ReaderOptionShortSpec>,
    tokenRest: string,
  ): boolean {
    if (tokenRest.startsWith("=")) {
      this.#consumeOptionValues(shortContext, tokenRest.slice(1));
      return true;
    }
    if (tokenRest.length === 0) {
      this.#consumeOptionValues(shortContext, null);
      return true;
    }
    if (shortContext.spec.consumeGroupRestAsValue) {
      this.#consumeOptionValues(shortContext, tokenRest);
      return true;
    }
    this.#consumeOptionValues(shortContext, null);
    return false;
  }

  #consumeOptionValues(
    context: Context<ReaderOptionLongSpec>,
    valueInlined: string | null,
  ) {
    const value = { inlined: valueInlined, separated: new Array<string>() };
    const { identifier, values, spec } = context;
    values.push(value);
    while (true) {
      const nextToken = this.#tokens[this.#parsedIndex];
      if (!spec.nextGuard(value, nextToken)) {
        return;
      }
      const token = this.#consumeToken();
      if (this.#parsedDouble) {
        throw new TypoError(
          new TypoText(
            new TypoString(identifier, typoStyleConstants),
            new TypoString(`: Requires a value but got: `),
            new TypoString(`"--"`, typoStyleQuote),
            new TypoString(`.`),
          ),
        );
      }
      // TODO - should we allow consuming the EOF token ?
      if (token === undefined) {
        if (this.#completion) {
          this.#pendingOption = spec.completion ?? null;
          return;
        }
        throw new TypoError(
          new TypoText(
            new TypoString(identifier, typoStyleConstants),
            new TypoString(`: Requires a value, but got end of input.`), // TODO - hint at option value syntax ?
          ),
        );
      }
      // TODO - is that weird, could a valid value start with dash ?
      if (token.startsWith("-")) {
        throw new TypoError(
          new TypoText(
            new TypoString(identifier, typoStyleConstants),
            new TypoString(`: Requires a value, but got: `),
            new TypoString(`"${token}"`, typoStyleQuote),
            new TypoString(`.`),
          ),
        );
      }
      value.separated.push(token);
    }
  }

  #throwUnknownOptionError(inputIdentifier: string): never {
    const candidatesIdentifiers = [];
    for (const identifier of this.#optionLongContextByIdentifier.keys()) {
      candidatesIdentifiers.push(identifier);
    }
    for (const identifier of this.#optionShortContextByIdentifier.keys()) {
      candidatesIdentifiers.push(identifier);
    }
    const errorText = new TypoText();
    errorText.push(new TypoString(`Unknown option: `));
    errorText.push(new TypoString(`"${inputIdentifier}"`, typoStyleQuote));
    if (candidatesIdentifiers.length === 0) {
      errorText.push(new TypoString(`, no options are registered.`));
    } else {
      errorText.push(new TypoString(`.`));
      suggestHintMessage(
        errorText,
        inputIdentifier,
        candidatesIdentifiers.map((candidateIdentifier) => ({
          reference: candidateIdentifier,
          hint: new TypoString(candidateIdentifier, typoStyleConstants),
        })),
      );
    }
    throw new TypoError(errorText);
  }
}

function isValidOptionKey(name: string): boolean {
  return name.length > 0 && !name.includes("=") && !name.includes("\0");
}

type Context<Spec> = {
  identifier: string;
  spec: Spec;
  values: Array<ReaderOptionValue>;
};
