---
lat:
  require-code-mention: true
---
# Tests

What the action promises, one spec per test. Each spec is pointed at by an `@lat:` comment in the test that covers it.

Unit tests live in `tests/unit/` and run with `npm test`.

## Main step

The entry point of the action, [[src/main.ts#run]].

### Runs and logs a greeting

The main step logs a greeting and does not mark the job as failed.
