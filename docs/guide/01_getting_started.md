# Getting Started

## Installation

```sh
npm install cli-kiss
```

## Your first CLI

Example minimal "greet" CLI with:

- a required `name` positional argument
- optional `--loud` boolean flag

```ts
import * as cli from "cli-kiss";

const greetCommand = cli.command(
  { description: "Greet someone" },
  cli.operation(
    {
      options: {
        loud: cli.optionFlag({
          long: "loud",
          description: "Print in uppercase",
        }),
      },
      positionals: [
        cli.positionalRequired({
          type: cli.typeString("name"),
          description: "The name of the person to greet",
        }),
      ],
    },
    async (_context, { options: { loud }, positionals: [name] }) => {
      const message = `Hello, ${name}!`;
      console.log(loud ? message.toUpperCase() : message);
    },
  ),
);

await cli.runAndExit("greet", process.argv.slice(2), {}, greetCommand, {
  buildVersion: "1.0.0",
});
```

Run it:

```sh
greet Alice
```

```text
Hello, Alice!
```

Pass a flag:

```sh
greet --loud Alice
```

```text
HELLO, ALICE!
```

Help and color (built-in):

```sh
greet --help --color
```

```text
Usage: greet <name>

Greet someone

Positionals:
  <name>  The name of the person to greet

Options:
  --loud[=no]  Print in uppercase
```

Version (built-in):

```sh
greet --version
```

```text
greet 1.0.0
```

## Project structure

A typical `cli-kiss` project looks like this:

```text
my-cli/
├── src/
│   ├── index.ts        ← entry point: calls runAndExit
│   └── commands/
│       ├── deploy.ts   ← command(...) definitions
│       └── rollback.ts
└── package.json
```

Each command lives in its own file and is composed together in the entry point.
See the [Commands](./02_commands) guide to learn how.
