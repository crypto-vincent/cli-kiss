import { expect, it } from "@jest/globals";
import {
  command,
  Command,
  commandChained,
  commandWithSubcommands,
  complete,
  operation,
  optionFlag,
  optionRepeatable,
  optionSingleValue,
  positionalRequired,
  positionalVariadics,
  typeChoice,
  typeList,
  typeTuple,
} from "../src";
import { completionInput } from "../src/lib/Complete";

it("run", async function () {
  const format = typeChoice("format", ["json", "text"]);
  const region = typeChoice("region", ["local", "remote"]);
  let executions = 0;
  async function execute() {
    executions++;
  }
  const deploy = command(
    { description: "Deploy" },
    operation(
      {
        options: {
          format: optionSingleValue({
            long: "format",
            short: "f",
            aliases: { longs: ["output-format"] },
            type: format,
          }),
          loud: optionFlag({ long: "loud", short: "l" }),
          region: optionRepeatable({ long: "region", type: region }),
        },
        positionals: [
          positionalVariadics({ endDelimiter: "END", type: region }),
          positionalRequired({ type: format }),
        ],
      },
      execute,
    ),
  );

  const root = commandWithSubcommands(
    { description: "Tool" },
    operation(
      {
        options: { verbose: optionFlag({ long: "verbose" }) },
        positionals: [],
      },
      execute,
    ),
    { deploy },
  );

  expectCompletions(root, [], "dep", ["deploy"]);
  expectCompletions(root, [], "--fo", []);
  expectCompletions(root, ["deploy"], "--", [
    "--verbose",
    "--format",
    "--output-format",
    "--loud",
    "--region",
  ]);

  expectCompletions(root, ["deploy", "--format"], "j", ["json"]);
  expectCompletions(root, ["deploy"], "--format=j", ["--format=json"]);
  expectCompletions(root, ["deploy"], "--output-format=t", [
    "--output-format=text",
  ]);
  expectCompletions(root, ["deploy"], "-lft", ["-lftext"]);
  expectCompletions(root, ["deploy"], "-l=n", ["-l=no", "-l=n"]);
  expectCompletions(root, ["deploy", "--format=json"], "--output", []);
  expectCompletions(root, ["deploy", "--region", "local"], "--region=r", [
    "--region=remote",
  ]);

  expectCompletions(root, ["deploy", "--"], "lo", ["local"]);
  expectCompletions(root, ["deploy", "--"], "--fo", []);
  expectCompletions(root, ["deploy", "local"], "E", ["END"]);
  expectCompletions(root, ["deploy", "local", "END"], "j", ["json"]);

  const chained = commandChained(
    { description: "Chain" },
    operation(
      { options: {}, positionals: [positionalRequired({ type: region })] },
      execute,
    ),
    deploy,
  );
  expect(complete(chained, { before: [], partial: "lo" })).toStrictEqual([
    "local",
  ]);
  expect(
    complete(chained, { before: ["local"], partial: "--fo" }),
  ).toStrictEqual(["--format"]);

  expect(typeList(format).completion?.("json,t")).toStrictEqual(["json,text"]);
  expect(typeTuple([format, region]).completion?.("j")).toStrictEqual([
    "json,",
  ]);
  expect(typeTuple([format, region]).completion?.("json,r")).toStrictEqual([
    "json,remote",
  ]);

  const line = 'tool deploy --format="json lBAD" --loud';
  const cursor = line.indexOf("BAD");
  expect(completionInput(line, cursor)).toStrictEqual({
    before: ["deploy"],
    partial: "--format=json l",
    end: line.indexOf(" --loud"),
    after: ["--loud"],
  });
  expect(
    complete(root, {
      before: ["deploy"],
      partial: "--lo",
      after: ["--loud"],
    }),
  ).toStrictEqual([]);
  expect(
    complete(root, {
      before: ["deploy"],
      partial: "--for",
      after: ["--output-format=text"],
    }),
  ).toStrictEqual([]);
  expect(
    complete(root, {
      before: ["deploy"],
      partial: "--lo",
      after: ["-l"],
    }),
  ).toStrictEqual([]);
  expect(
    complete(root, {
      before: ["deploy"],
      partial: "--reg",
      after: ["--region", "local"],
    }),
  ).toStrictEqual(["--region"]);
  expect(
    complete(root, {
      before: ["deploy"],
      partial: "--lo",
      after: ["--", "--loud"],
    }),
  ).toStrictEqual(["--loud"]);
  expect(
    complete(root, {
      before: ["deploy", "--format"],
      partial: "j",
      after: ["--loud"],
    }),
  ).toStrictEqual(["json"]);
  expect(
    complete(root, {
      before: ["deploy"],
      partial: "-l",
      after: ["--loud"],
    }),
  ).toStrictEqual([]);
  expect(
    completionInput("tool deploy --lo --region local | other --loud", 16),
  ).toStrictEqual({
    before: ["deploy"],
    partial: "--lo",
    end: 16,
    after: ["--region", "local"],
  });
  expect(executions).toStrictEqual(0);
});

function expectCompletions<Context, Result>(
  cmd: Command<Context, Result>,
  before: Array<string>,
  partial: string,
  expected: Array<string>,
) {
  expect(complete(cmd, { before, partial })).toStrictEqual(expected);
}
