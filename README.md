# ⚡ alchemy-turbo-cache

A [Turbo](https://turborepo.dev) remote cache on Cloudflare Workers and R2, declared by an [Alchemy](https://alchemy.run) Stack. One call declares a Worker, a bucket with lifecycle expiry, and a generated token for each team.

This MIT package is version `0.1.0` and is not published to npm. It was extracted from [rat-stack](https://github.com/joelhooks/rat-stack/tree/main/packages/turbo-cache).

## Install and deploy

Install from a reviewed Git commit, not the npm registry:

```sh
pnpm add github:joelhooks/alchemy-turbo-cache#<reviewed-commit>
```

The package builds its exports during installation. Use Node 24.18.0 or newer and pnpm 11.3.0. Your project supplies the Effect runtime. Pin `effect` and `@effect/platform-node` to the same 4.2.x patch (`~4.2.0` peers). We test against 4.2.0 and 4.2.2. Pin `alchemy` and `@alchemy.run/cloudflare` to the same version, either `2.0.0-beta.87` or `2.0.0-beta.88`. CI tests both. Clients older than beta.88 can't read a state store that beta.88 has upgraded, so move the project and its token reader together.

Create `cache.ts`. The module must default-export the cartridge so Alchemy can load the same declaration inside the Worker runtime:

```ts
import { turboCache } from "alchemy-turbo-cache";

export default turboCache({
  main: import.meta.url,
  resourceNamePrefix: "BuildCache",
  teams: ["app"],
  readers: ["app"],
  retentionDays: 7,
});
```

Include it in `alchemy.run.ts`:

```ts
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Effect } from "effect";
import Cache from "./cache.js";

export default Alchemy.Stack(
  "App",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state({ workerName: "app-state-store" }),
  },
  Effect.gen(function* stack() {
    const cache = yield* Cache;
    return { cacheUrl: cache.url };
  }),
);
```

Inject `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` into the process with your secret tool, then run your Stack's authorized deployment command, for example `pnpm exec alchemy deploy --stage prod`. Do not put credentials into shell arguments, source files, or deployment output.

Every team, retention interval and resource prefix is explicit. `main` points at the module that default-exports the cartridge, not the package entry. `retainStages` defaults to `["prod"]` and applies to the Worker, bucket and generated tokens. Set it explicitly to retain other stages, or use `[]` for disposable resources.

The resource names are `${resourceNamePrefix}`, `${resourceNamePrefix}Foundation/${resourceNamePrefix}Bucket`, and `${resourceNamePrefix}Foundation/${resourceNamePrefix}Token-${team}`. Prefixes must be distinct within a Stack. Renaming a prefix or team changes resource identity; it does not rotate or migrate existing state. Retention starts at upload, reads do not extend it, and R2 lifecycle deletion is asynchronous.

`readers` opts listed teams into a second, read-only credential. It defaults to `[]`; every entry must also appear in `teams`, or cartridge construction fails before declaring resources. Each enabled reader adds `${resourceNamePrefix}Foundation/${resourceNamePrefix}ReaderToken-${team}` with the same `retainStages` policy. Adding readers leaves the Worker, bucket and writer token identities unchanged. Existing deployments need one authorized Stack deployment to create the reader resources; no writer-token rotation is needed.

## Hand off the token

After deployment, inject the same Cloudflare variables with your secret tool and run:

```sh
pnpm exec alchemy-turbo-cache-token \
  --stack App \
  --stage prod \
  --state-store app-state-store \
  --prefix BuildCache \
  --teams app \
  --team app \
  --role writer \
  -- gh secret set TURBO_TOKEN -R <owner/repo>
```

For a reader, use the same identity flags and select the other role:

```sh
pnpm exec alchemy-turbo-cache-token \
  --stack App --stage prod --state-store app-state-store \
  --prefix BuildCache --teams app --team app --role reader \
  -- gh secret set TURBO_READER_TOKEN -R <owner/repo>
```

`--role` accepts `reader` or `writer` and defaults to `writer` for existing callers. A reader handoff requires a completed reader resource; it never generates a missing token or falls back to the writer.

`--stack`, `--stage`, `--state-store`, `--prefix` and `--teams` must match the deployed Stack. `--teams` accepts a comma-separated list; `--team` selects one entry. The CLI reads completed Alchemy state. It forces `CI=true` in its config provider and disables state-store provisioning, so it cannot bootstrap or upgrade the store during a read.

Only the receiving command's stdin gets the token. Its stdout and stderr are suppressed. The parent prints only `TURBO_API=<origin>` and `TURBO_TEAM=<slug>` after a successful handoff. The receiver must be trusted. Failures preserve the source tag and message, but never serialize credential fields or the source cause.

Set `TURBO_API` and `TURBO_TEAM` as repository variables using those printed values. `TURBO_API` is the origin without `/v8`. The example receiver sets `TURBO_TOKEN` as a repository secret. No GitHub or Cloudflare writes happen merely by importing this package.

## CI presets

Trusted main and same-repository pull requests can read and write:

```yaml
env:
  TURBO_API: ${{ vars.TURBO_API }}
  TURBO_TEAM: ${{ vars.TURBO_TEAM }}
  TURBO_TOKEN: ${{ secrets.TURBO_TOKEN }}
  TURBO_CACHE: local:rw,remote:rw
  TURBO_RUN_SUMMARY: "true"
```

Give deploy builds, local and agent gates, and approved fork PR runs a reader instead of a writer:

```yaml
env:
  TURBO_API: ${{ vars.TURBO_API }}
  TURBO_TEAM: ${{ vars.TURBO_TEAM }}
  TURBO_TOKEN: ${{ secrets.TURBO_READER_TOKEN }}
  TURBO_REMOTE_CACHE_SIGNATURE_KEY: ${{ secrets.TURBO_REMOTE_CACHE_SIGNATURE_KEY }}
  TURBO_CACHE: remote:r
  TURBO_RUN_SUMMARY: "true"
```

Fork pull requests get no secrets by default. A reader is the appropriate role if an explicit security policy permits cache access for a fork run, but it still exposes the team's cached artifacts and any supplied signing key to that code. Do not use `pull_request_target` to give untrusted fork code secrets. Turbo still executes tasks when remote caching is unconfigured or unavailable.

A nightly canary should turn every read off while continuing to populate caches:

```yaml
env:
  TURBO_CACHE: local:w,remote:w
  TURBO_RUN_SUMMARY: "true"
```

Run the same tasks as main. A failing uncached canary alongside green cached checks is a reason to inspect task inputs and environment declarations for incomplete hashes, not proof that every failure is a hash bug.

Upload run summaries after either workflow, including failures:

```yaml
- uses: actions/upload-artifact@v4
  if: always()
  with:
    name: turbo-runs
    path: .turbo/runs/*.json
    include-hidden-files: true
    if-no-files-found: ignore
```

## Signing and trust

Recommend Turbo's artifact signing in `turbo.json`:

```json
{
  "remoteCache": { "signature": true }
}
```

Give trusted CI a separate `TURBO_REMOTE_CACHE_SIGNATURE_KEY`. Turbo signs and verifies artifacts; the Worker stores `x-artifact-tag` unchanged and does not verify the archive itself.

A reader holding the signing key can verify signed artifacts but cannot replace them. The signing key alone is not a write path: the Worker still requires a writer credential for uploads. A reader can see the team's artifacts; it is not a confidentiality boundary within the team. If its signing key leaks, rotate that key before trusting artifacts from any writer that may also be compromised.

A trusted writer in a team can poison that team's cache. A writer token is permission to replace artifacts, not evidence that the outputs are correct. Signing stops someone holding only the bucket or a leaked cache token from forging accepted artifacts, provided they do not also hold the signing key. A writer holding that key can still sign poisoned outputs.

Each token authorizes exactly one team slug. Missing or bad bearers get 401 before storage access; a token presented for another team gets 403. Authentication hashes each configured credential with SHA-256 and compares every digest using Workers-native `crypto.subtle.timingSafeEqual`, with no early return. Artifact hashes accept only ASCII letters, digits, `_` and `-`.

Readers may call GET and HEAD `/v8/artifacts/:hash`, GET `/v8/artifacts/status`, and POST `/v8/artifacts` for bulk metadata queries. PUT `/v8/artifacts/:hash` and POST `/v8/artifacts/events` return 403 for readers before storage access. Writers keep access to all six routes. The [pinned Turbo 2.11.9 client](https://github.com/vercel/turborepo/blob/v2.11.9/crates/turborepo-api-client/src/lib.rs#L316-L419) uses POST for the read-only bulk query and HEAD as its fallback, so a reader cannot be restricted to HTTP GET alone.

The Worker implements authenticated GET, HEAD, PUT, status, events and bulk queries under `/v8/artifacts`. There are no debug, populate, count or expiry-override routes. Bodies stream to and from R2. GET and HEAD preserve byte length, duration and signature metadata. Responses disable caching at the edge.

## Exports and checks

- `alchemy-turbo-cache`: `turboCache(options)` and `TurboCacheOptions`.
- `alchemy-turbo-cache/protocol`: `artifactHandler(storage, credentials)` and `TeamCredential` for integration in a Workers-native runtime.
- `alchemy-turbo-cache/token`: `handoffToken(readState, options)`, its options and error type.
- `alchemy-turbo-cache-token`: the stdin-only handoff executable.

```sh
pnpm install --frozen-lockfile
pnpm gate
```

The gate checks types and formatting, runs the Ultracite oxlint fence and runtime tests, then builds declarations and JavaScript. Tests run local workerd with no Cloudflare account. Generated cases check team isolation, byte-identical round trips, HEAD agreement and auth before storage. A real Turbo 2.11.9 writer signs and uploads an artifact; a reader with `TURBO_CACHE=remote:r` and the signing key must get a REMOTE hit with no local cache. Reader misses do not upload, and attempted reader uploads get 403. A local cartridge deployment proves reader opt-in preserves writer state and adds only the reader resource. Token tests check stdin-only delivery, suppressed receiver output, safe failure diagnostics and the provisioning guard.

Local tests do not prove live account access, lifecycle deletion or GitHub credential delivery. Those checks belong to the deployment owner.

## Credit

Protocol behavior was learned from [AdiRishi/turborepo-remote-cache-cloudflare at `b0aaab5c`](https://github.com/AdiRishi/turborepo-remote-cache-cloudflare/tree/b0aaab5c3063dd5f8d15e38e69398a0c040edcda) (MIT). The implementation was written independently against Turbo's API client. See [PROVENANCE.md](./PROVENANCE.md).

## License

MIT
