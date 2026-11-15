import { timingSafeEqual } from "node:crypto";

import { expect, it } from "@effect/vitest";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { Effect, Redacted, Schema } from "effect";
import { vi } from "vitest";

import { artifactHandler } from "../src/protocol.js";

const storage = () => Effect.die("Authentication must precede storage");

it.effect.prop(
  "compares every digest and allows readers exactly the accepted read-route pairs",
  { suffix: Schema.String },
  ({ suffix: raw }) =>
    Effect.gen(function* compareEveryCredential() {
      const compare = vi.fn((a: ArrayBuffer, b: ArrayBuffer) =>
        timingSafeEqual(new Uint8Array(a), new Uint8Array(b)),
      );
      const native = Object.getOwnPropertyDescriptor(crypto.subtle, "timingSafeEqual");
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          if (native === undefined) {
            Reflect.deleteProperty(crypto.subtle, "timingSafeEqual");
          } else {
            Object.defineProperty(crypto.subtle, "timingSafeEqual", native);
          }
        }),
      );
      Object.defineProperty(crypto.subtle, "timingSafeEqual", {
        configurable: true,
        value: compare,
      });
      const suffix = Buffer.from(raw).toString("hex");
      const credentials = [
        { team: "alpha", token: Effect.succeed(Redacted.make(`writer:${suffix}`)) },
        {
          role: "reader" as const,
          team: "alpha",
          token: Effect.succeed(Redacted.make(`reader:${suffix}`)),
        },
        { team: "beta", token: Effect.succeed(Redacted.make(`other:${suffix}`)) },
      ];
      const handle = artifactHandler({ get: storage, head: storage, put: storage }, credentials);
      for (const [bearer, status] of [
        [`writer:${suffix}`, 200],
        [`reader:${suffix}`, 200],
        [`wrong:${suffix}`, 401],
        [undefined, 401],
      ] as const) {
        compare.mockClear();
        const response = yield* handle(
          new Request("https://cache.example.test/v8/artifacts/status?slug=alpha", {
            headers: bearer === undefined ? {} : { authorization: `Bearer ${bearer}` },
          }),
        );
        expect(response.status).toBe(status);
        expect(compare).toHaveBeenCalledTimes(credentials.length);
        for (const [expected, presented] of compare.mock.calls) {
          expect(expected.byteLength).toBe(32);
          expect(presented.byteLength).toBe(32);
        }
      }
      for (const [method, path, team] of [
        ["PUT", "abc", "alpha"],
        ["POST", "events", "alpha"],
        ["GET", "abc", "beta"],
        ["HEAD", "abc", "beta"],
        ["GET", "status", "beta"],
        ["POST", "", "beta"],
      ] as const) {
        const response = yield* handle(
          new Request(
            `https://cache.example.test/v8/artifacts${path === "" ? "" : `/${path}`}?slug=${team}`,
            {
              headers: { authorization: `Bearer reader:${suffix}` },
              method,
            },
          ),
        );
        expect(response.status).toBe(403);
      }
      const readHandle = artifactHandler(
        { get: () => Effect.succeed(null), head: () => Effect.succeed(null), put: storage },
        credentials,
      );
      for (const [path, accepted] of [
        ["artifact", { GET: 404, HEAD: 404, PUT: 403 }],
        ["status", { GET: 200 }],
        ["events", { POST: 403 }],
        ["", { POST: 200 }],
      ] as const) {
        for (const method of ["GET", "HEAD", "POST", "PUT"] as const) {
          const pair = Object.entries(accepted).find(([name]) => name === method);
          const response = yield* readHandle(
            new Request(
              `https://cache.example.test/v8/artifacts${path === "" ? "" : `/${path}`}?slug=alpha`,
              {
                body: method === "POST" ? JSON.stringify({ hashes: [] }) : null,
                headers: { authorization: `Bearer reader:${suffix}`, "content-length": "0" },
                method,
              },
            ),
          );
          expect(response.status).toBe(pair?.[1] ?? 404);
        }
      }
    }).pipe(Effect.provide(RuntimeContext.phantom), Effect.scoped),
);
