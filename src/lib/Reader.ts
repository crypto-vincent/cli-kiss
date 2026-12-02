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

export type ReaderCompletionState = {
  readonly pendingOption: ReaderOptionCompletion | null | undefined;
  readonly positional: ((partial: string) => string[]) | null | undefined;
  readonly optionsEnded: boolean;
  readonly longOptions: ReadonlyMap<
    string,
    { readonly spec: Readonly<ReaderOptionLongSpec> }
  >;
  readonly shortOptions: ReadonlyMap<
    string,
    { readonly spec: Readonly<ReaderOptionShortSpec> }
  >;
  shortOptionsIn(
    token: string,
  ): Iterable<
    readonly [
      { readonly spec: Readonly<ReaderOptionShortSpec> },
      number,
      number | undefined,
    ]
  >;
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

  /** Records later options in the current scope without advancing the cursor. */
  consumeOptionsAfterCursor(tokens: readonly string[]): void {
    if (
      this.#parsedDouble ||
      this.#pendingOption !== undefined ||
      tokens.length === 0
    )
      return;
    const remaining = new ReaderArgs(tokens, true);
    remaining.#optionLongContextByIdentifier =
      this.#optionLongContextByIdentifier;
    remaining.#optionShortContextByIdentifier =
      this.#optionShortContextByIdentifier;
    remaining.consumeRemainingPositionals();
  }

  consumeRemainingPositionals(): void {
    while (true) {
      try {
        if (this.consumePositional() === undefined) return;
      } catch {
        // The reader has consumed the invalid token. Continue scanning.
      }
    }
  }

  /** Returns the parse state at the cursor after command traversal. */
  completionState(): ReaderCompletionState {
    return {
      pendingOption: this.#pendingOption,
      positional: this.#positionalCompletion,
      optionsEnded: this.#parsedDouble,
      longOptions: this.#optionLongContextByIdentifier,
      shortOptions: this.#optionShortContextByIdentifier,
      shortOptionsIn: (token) => this.#shortOptionsIn(token),
    };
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
      let start = 1;
      for (const [option, end, valueStart] of this.#shortOptionsIn(token)) {
        const inlined =
          valueStart === undefined ? null : token.slice(valueStart);
        this.#consumeOptionValues(option, inlined);
        if (valueStart !== undefined || end === token.length) {
          return true;
        }
        start = end;
      }
      this.#throwUnknownOptionError(`-${token.slice(start)}`);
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

  *#shortOptionsIn(
    token: string,
  ): IterableIterator<
    [Context<ReaderOptionShortSpec>, number, number | undefined]
  > {
    let start = 1;
    for (let end = 2; end <= token.length; end++) {
      const option = this.#optionShortContextByIdentifier.get(
        `-${token.slice(start, end)}`,
      );
      if (option !== undefined) {
        yield [option, end, shortOptionValueStart(option.spec, token, end)];
        start = end;
      }
    }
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

function shortOptionValueStart(
  spec: ReaderOptionShortSpec,
  token: string,
  end: number,
): number | undefined {
  if (token[end] === "=") return end + 1;
  if (spec.consumeGroupRestAsValue && end < token.length) return end;
  return undefined;
}

function isValidOptionKey(name: string): boolean {
  return name.length > 0 && !name.includes("=") && !name.includes("\0");
}

type Context<Spec> = {
  identifier: string;
  spec: Spec;
  values: Array<ReaderOptionValue>;
};
