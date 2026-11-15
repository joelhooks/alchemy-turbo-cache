# Mutation checks

Each planted bug was tested in isolation and reverted. Every final mutation produced a failing test, not a compiler failure. The normal gate runs with the original implementation restored.

| Property                         | Planted bug                                                                      | Observed failure                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Adoption contract                | Append `Worker` to the Worker resource id instead of using the prefix unchanged. | The exact resource-fqn assertion found `TurboCacheWorker` instead of `TurboCache`. |
| Team isolation                   | Remove the team prefix from the R2 artifact key.                                 | The other team's GET returned 200 instead of 404.                                  |
| Byte-identical round trip        | Store `corrupt` instead of the request body.                                     | Returned bytes did not equal the generated payload.                                |
| HEAD agrees with GET             | Return status 201 for a successful HEAD.                                         | HEAD status differed from GET's 200.                                               |
| Bad bearer never reaches storage | Call `bucket.head` before returning the bad-bearer 401.                          | The fixture's forbidden storage function ran.                                      |
| Real Turbo remote hit            | Acknowledge PUT without storing the artifact.                                    | The second run did not report `1 cached, 1 total`.                                 |
| Token delivered through stdin    | Send an empty stream instead of the deployed token.                              | The receiver failed its hash check.                                                |
| Receiver stdout suppressed       | Change stdout from `ignore` to `inherit`.                                        | The outer process captured the fixture token.                                      |
| Receiver stderr suppressed       | Change stderr from `ignore` to `inherit`.                                        | The outer process captured the fixture token.                                      |
| Read-only state                  | Enable state updates and set the local CI override to false.                     | Bootstrap or upgrade no longer failed as required.                                 |
| Source diagnostics preserved     | Replace the source tag and message with a generic failure.                       | The source tag assertion failed.                                                   |
| Credential fields excluded       | Serialize the whole source failure into the message.                             | The error included the fixture credential field.                                   |

## Reader credentials (0.1.0)

| Property                       | Planted bug                                                  | Observed failure                                                       |
| ------------------------------ | ------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Reader default-deny allow-list | Drop the reader allow-list guard.                            | Generated reader authorization returned 400 instead of 403 on PUT.     |
| Reader team configuration      | Drop the subset check before resource declarations.          | The generated invalid-reader configuration no longer threw.            |
| Reader PUT refusal             | Check PATCH instead of PUT in the reader role guard.         | Reader PUT returned 400 instead of 403.                                |
| Reader events refusal          | Remove events from the reader role guard.                    | Reader events returned 204 instead of 403.                             |
| Reader team isolation          | Remove the credential-team comparison.                       | A cross-team reader reached the forbidden storage fixture.             |
| Every credential compared      | Compare only the first configured credential.                | The native comparison spy recorded one call instead of three.          |
| Role-specific handoff          | Ignore the requested role when selecting the state resource. | Reader handoff failed because it requested the writer resource.        |
| Signed reader remote hit       | Route reader artifact lookups to a missing key.              | The real Turbo reader reported zero cached tasks instead of one.       |
| Stable reader identity         | Rename ReaderToken to ReaderTokenV2.                         | The deployed resource-fqn assertion found the renamed reader resource. |

The comparison property generates bearer suffixes and checks writers, readers, bad bearers and missing bearers. Each generated bearer also exercises the route-kind × method matrix, distinguishing permitted reader pairs, forbidden writes, and unimplemented pairs. Runtime properties run in workerd and use a storage fixture that dies if denied requests reach it. The signed real-Turbo seam also rejects a wrong signing key, reads a writer upload with a reader credential, checks reader misses leave no upload, and checks an explicit reader upload attempt reports 403 and leaves no artifact.

## Test repaired during extraction

The inherited receiver-output test spied on the parent's JavaScript `process.stdout.write` and `process.stderr.write`. The stdout-inheritance mutation survived because a child's inherited file descriptor does not call those JavaScript methods.

`test/fixtures/handoff.mjs` now runs the built token helper in a separate process. A receiver deliberately echoes its stdin to both output streams. `test/token.test.ts` captures that process's combined output and requires it to be empty. Both the stdout and stderr inheritance mutations fail this stronger check.

The existing stdin hash check also verifies that the token is absent from the receiver's argv and environment. The runtime suite additionally checks signature metadata, bulk queries, invalid hash characters, duplicate slugs and rejected team ids.
