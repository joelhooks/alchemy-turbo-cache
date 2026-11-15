import { expect, it } from "@effect/vitest";
import { Schema } from "effect";

import { turboCache } from "../src/index.js";

it.prop(
  "rejects reader teams absent from teams before declaring resources",
  { name: Schema.String },
  ({ name }) => {
    const team = `configured-${Buffer.from(name).toString("hex")}`;
    expect(() =>
      turboCache({
        main: import.meta.url,
        readers: [`missing-${team}`],
        resourceNamePrefix: "Example",
        retentionDays: 7,
        teams: [team],
      }),
    ).toThrow(
      "The reader configuration is invalid. Every reader must name a configured team. Fix: add the team to teams or fix the name in readers.",
    );
  },
);
