import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, Redacted, Result } from "effect";

import { handoffToken } from "../src/token.js";

for (const role of ["reader", "writer"] as const) {
  it.effect(`hands off only the ${role} resource and refuses a missing role without fallback`, () =>
    Effect.gen(function* roleHandoff() {
      const requested: string[] = [];
      const fqn = `ExampleFoundation/Example${role === "reader" ? "ReaderToken" : "Token"}-alpha`;
      const options = {
        args: [
          "-e",
          "let input='';process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{process.stdout.write(input);process.stderr.write(input);process.exit(input==='test-only-role-token'?0:9)});",
        ],
        command: process.execPath,
        resourceNamePrefix: "Example",
        role,
        team: "alpha",
        teams: ["alpha"],
      };
      const read = (key: string) =>
        Effect.sync(() => {
          requested.push(key);
          if (key === "Example") {
            return { attr: { url: "https://cache.example.test" }, status: "created" };
          }
          if (key === fqn) {
            return {
              attr: { text: Redacted.make("test-only-role-token") },
              resourceType: "Alchemy.Random",
              status: "created",
            };
          }
          return null;
        });
      expect(yield* handoffToken(read, options)).toEqual({
        TURBO_API: "https://cache.example.test",
        TURBO_TEAM: "alpha",
      });
      expect(requested).toEqual([fqn, "Example"]);
      requested.length = 0;
      const missing = yield* handoffToken(
        (key) => (key === fqn ? Effect.succeed(null) : read(key)),
        options,
      ).pipe(Effect.result);
      expect(Result.isFailure(missing)).toBe(true);
      expect(requested).toEqual(["Example"]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
}
