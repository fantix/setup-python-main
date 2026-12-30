# Development

How the code is laid out and which commands check it. The action is TypeScript on Node 24, built like setup-python so its code is easy to port.

## Code layout

Where things live in the repo.

- [[README.md]] is the guide for users of the action.
- [[action.yml]] declares the inputs, the outputs and the two entry points.
- [[src]] holds the TypeScript. [[src/setup.ts]] is the main step and only calls [[src/main.ts#run]], so tests can import the code without running it. [[src/cache-save.ts]] is the post step in the same way, calling [[src/post.ts#runPost]].
- [[dist]] holds the bundle that the runner executes. It is committed, so `uses: fantix/setup-python-main@<any ref>` works without a build step.
- [[tests/unit]] holds the unit tests and [[tests/e2e]] the end-to-end check script. Their specs are in [[tests]].

## Commands

The npm scripts that build and check the code. Run them before every push.

| Command | What it does |
| --- | --- |
| `npm run build` | Empties `dist/`, then bundles the two entry points into `dist/setup` and `dist/cache-save` with ncc. Run it after every change to `src/` and commit the result. |
| `npm run format` | Formats the code with Prettier. `npm run format-check` only checks. |
| `npm run typecheck` | Type-checks `src/` and `tests/` with `tsc`. |
| `npm test` | Runs the unit tests with Vitest. |
| `lat check` | Checks the links and test specs in `lat.md/`. |

Prettier skips Markdown, because the `lat.md/` files have their own layout rules.

## Testing

Tests are the safety net: if some code turns out sloppy, the behavior still holds. Every change adds the tests for what it builds.

- Unit tests cover logic that needs no build, such as reading inputs, making cache keys, finding the commit and choosing which cache entries to delete. Calls to GitHub, to the cache and to the build tools are faked.
- End-to-end tests run the real action with `uses: ./` on every supported runner. The check script [[tests/e2e/check.py]] then runs on the interpreter that was set up and checks what a user would see.
- The checks that should hold for setup-python too also run after the real `actions/setup-python`. If one fails there, the check is wrong. This keeps "works like setup-python" honest.

Each test points at its spec in [[tests]] with an `@lat:` comment, and `lat check` fails when a spec has no test. lat reads these comments only in tracked source files such as `.ts` and `.py`, not in workflow files or under folders whose name starts with a dot. So every end-to-end check lives in the check script, and the workflow only calls it.

End-to-end runs must not share build cache entries with each other or with real use, see [[action#Build cache]].

The end-to-end jobs build whatever CPython `main` is at that moment. When a job fails because `main` itself does not build, that is not our bug. Run it again later, or run the workflow by hand with the last good commit. Do not change our code to work around it.

## Releases

Publish a GitHub release with a tag like `v1.2.3` on a commit of `main` whose CI is green. The workflow [[.github/workflows/release.yml]] then moves the major tag, such as `v1`, to that commit, so users of `@v1` get it.

It leaves the tag alone when a higher release of the same major exists, so a fix for an older minor version does not move it back. It can also be run by hand with a tag.

Dependabot, set up in [[.github/dependabot.yml]], opens weekly pull requests for npm packages and for the actions in the workflows. Dev tools come grouped, except for major updates. Dependabot does not rebuild `dist/`, so CI fails on a pull request that updates a runtime package until someone checks it out, runs `npm run build` and commits `dist/`.

## CI

The workflow [[.github/workflows/ci.yml]] runs on every push to `main`, on every pull request, and by hand from the Actions tab.

It runs the commands above on Ubuntu: format, types, unit tests and `lat check`. Each check runs even when an earlier one failed, so one run shows every problem. It also rebuilds `dist/` and fails if the result differs from what is committed. `lat check` runs a pinned version of lat through `npx`, so its many dependencies stay out of `package.json`.

The workflow [[.github/workflows/e2e.yml]] runs the end-to-end checks, see [[tests#End-to-end checks]]. It runs them after the real setup-python, with Python 3.15 and the 3.16 pre-release. It runs this action with all the checks on Ubuntu x64 and arm64, macOS and Windows, then once more on the same commit to check a build cache hit. On Ubuntu it also runs with `update-environment: false`, which saves a pip cache that a later job then restores.
