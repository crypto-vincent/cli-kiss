import { expect, it } from "@jest/globals";
import * as cli from "../src";

it("run", async function () {
  const cmd = cli.command(
    { description: "Description" },
    cli.operation(
      {
        options: {
          option: cli.optionRepeatable({
            long: "option",
            type: cli.typeString(),
            aliases: {
              longs: ["option-alias1", "option-alias2"],
              shorts: ["pts", "o"],
            },
          }),
          flag1: cli.optionFlag({
            long: "flag1",
            aliases: { longs: ["flag1-alias"], shorts: ["fa"] },
          }),
          flag2: cli.optionFlag({
            long: "flag2",
            aliases: { longs: ["flag2-alias"], shorts: ["fb"] },
          }),
          weird: cli.optionRepeatable({
            long: "2",
            aliases: { shorts: ["2o"] },
            type: cli.typeString(),
          }),
          v1: cli.optionSingleValue({
            long: "v1",
            aliases: { shorts: ["va"] },
            type: cli.typeString(),
            impliedValueIfNotInlined: () => "bypass",
            fallbackValueIfAbsent: () => undefined,
          }),
          v2: cli.optionSingleValue({
            long: "v2",
            aliases: { shorts: ["vb"] },
            type: cli.typeString(),
            impliedValueIfNotInlined: () => "bypass",
            fallbackValueIfAbsent: () => undefined,
          }),
        },
        positionals: [],
      },
      async function (_context, inputs) {
        return inputs;
      },
    ),
  );
  const readerArgs = new cli.ReaderArgs([
    "--option=1.1",
    "--option-alias1=1.2",
    "--option-alias2",
    "1.3",
    "-pts=1.4",
    "-vbva=42",
    "-o",
    "1.5",
    "--flag1-alias",
    "--2=woops",
    "-fb2o=1.6",
  ]);
  const decoder = cmd.consumeAndMakeDecoder(readerArgs);
  const interpreter = decoder.decodeAndMakeInterpreter();
  const output = await interpreter.executeWithContext({});
  expect(output).toStrictEqual({
    options: {
      option: ["1.1", "1.2", "1.3", "1.4", "1.5"],
      flag1: true,
      flag2: true,
      weird: ["woops", "1.6"],
      v1: "42",
      v2: "bypass",
    },
    positionals: [],
  });
});
