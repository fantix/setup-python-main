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

## CI

The workflow [[.github/workflows/ci.yml]] runs on every push to `main`, on every pull request, and by hand from the Actions tab.

It runs the commands above on Ubuntu: format, types, unit tests and `lat check`. Each check runs even when an earlier one failed, so one run shows every problem. It also rebuilds `dist/` and fails if the result differs from what is committed. `lat check` runs a pinned version of lat through `npx`, so its many dependencies stay out of `package.json`.

The workflow [[.github/workflows/e2e.yml]] runs the end-to-end checks, see [[tests#End-to-end checks]]. It runs them after the real setup-python, with Python 3.15 and the 3.16 pre-release. It runs this action with all the checks on Ubuntu x64 and arm64, macOS and Windows, then once more on the same commit to check a build cache hit. On Ubuntu it also runs with `update-environment: false`, which saves a pip cache that a later job then restores.
