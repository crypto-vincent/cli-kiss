# Running your CLI

## `runAndExit`

`runAndExit` parses arguments, runs the matched command, and exits.

```ts
import * as cli from "cli-kiss";

await cli.runAndExit(cliName, cliArgs, context, command, options);
```

- `cliName` — `string` — Program name used in help and `--version` output
- `cliArgs` — `ReadonlyArray<string>` — Raw arguments. Typically
  `process.argv.slice(2)`.
- `context` — `Context` — Value forwarded to every command handler
- `command` — `Command<Context, void>` — The root command
- `options` — `object?` — See below

### Options

- `buildVersion` — `string?` — Enables `--version` flag; prints
  `<cliName> <buildVersion>`
- `usageOnHelp` — `boolean?` (default `true`) — Enables `--help` flag
- `usageOnError` — `boolean?` (default `true`) — Prints usage on parse errors
- `colorSetup` — `flag` / `env` / `always` / `never` (default `"flag"`). Use
  `"flag"` to add `--color` or `"env"` to read environment variables. Use
  `"always"` or `"never"` to force the mode.
- `onError` — `(error: unknown) => void` — Handles parse and runtime errors
- `onExit` — `(code: number) => never` (defaults to `process.exit`). Override it
  in tests.

### Exit codes

| Code | Reason                                  |
| ---- | --------------------------------------- |
| `0`  | Success, `--help`, or `--version`       |
| `1`  | Parse error or uncaught execution error |

## Full example

```ts
import * as cli from "cli-kiss";

type Ctx = { db: string };

const deployCmd = cli.command(
  { description: "Deploy to production" },
  cli.operation(
    {
      options: {
        dryRun: cli.optionFlag({
          long: "dry-run",
          description: "Simulate only",
        }),
      },
      positionals: [],
    },
    async ({ db }: Ctx, { options: { dryRun } }) => {
      if (dryRun) {
        console.log(`[dry-run] would deploy with DB: ${db}`);
      } else {
        console.log(`Deploying with DB: ${db}`);
      }
    },
  ),
);

const rootCmd = cli.commandWithSubcommands(
  { description: "My deployment CLI" },
  cli.operation(
    {
      options: {
        dbUrl: cli.optionSingleValue({
          long: "db",
          type: cli.typeUrl(),
          description: "Database URL",
          fallbackValueIfAbsent: () => new URL("postgres://localhost/mydb"),
        }),
      },
      positionals: [],
    },
    async (_ctx, { options: { dbUrl } }): Promise<Ctx> => ({
      db: dbUrl.toString(),
    }),
  ),
  { deploy: deployCmd },
);

await cli.runAndExit("my-cli", process.argv.slice(2), undefined, rootCmd, {
  buildVersion: "2.0.0",
});
```

Check it

```sh
my-cli --help
```

```text
Usage: my-cli <subcommand>

My deployment CLI

Subcommands:
  deploy  Deploy to production

Options:
  --db <url>  Database URL
```

Try it

```sh
my-cli deploy --dry-run
```

```text
[dry-run] would deploy with DB: postgres://localhost/mydb
```

## Color control

Colors are auto-detected by default (`colorSetup: "flag"` adds a `--color`
option). Override:

```ts
// Read from env vars (FORCE_COLOR, NO_COLOR), same as `--color=auto`
await cli.runAndExit("my-cli", args, ctx, cmd, { colorSetup: "env" });
// Force colors on
await cli.runAndExit("my-cli", args, ctx, cmd, { colorSetup: "always" });
// Force colors off (useful in CI)
await cli.runAndExit("my-cli", args, ctx, cmd, { colorSetup: "never" });
```

## Testing your CLI

Override `onExit` to prevent process exit during tests:

```ts
const exitCodes: number[] = [];
await cli.runAndExit("my-cli", ["--help"], undefined, myCommand, {
  colorSetup: "never",
  onExit: (code) => {
    exitCodes.push(code);
    return undefined as never;
  },
});
console.assert(exitCodes[0] === 0, "expected exit 0 for --help");
```
