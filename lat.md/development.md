# Development

How the code is laid out and which commands check it. The action is TypeScript on Node 24, built like setup-python so its code is easy to port.

## Code layout

Where things live in the repo.

- [[action.yml]] declares the action and its entry point.
- [[src]] holds the TypeScript. [[src/setup.ts]] is the main step and only calls [[src/main.ts#run]], so tests can import the code without running it.
- [[dist]] holds the bundle that the runner executes. It is committed, so `uses: fantix/setup-python-main@<any ref>` works without a build step.
- [[tests/unit]] holds the unit tests. Their specs are in [[tests]].

## Commands

The npm scripts that build and check the code. Run them before every push.

| Command | What it does |
| --- | --- |
| `npm run build` | Bundles `src/` into `dist/` with ncc. Run it after every change to `src/` and commit the result. |
| `npm run format` | Formats the code with Prettier. `npm run format-check` only checks. |
| `npm run typecheck` | Type-checks `src/` and `tests/` with `tsc`. |
| `npm test` | Runs the unit tests with Vitest. |
| `lat check` | Checks the links and test specs in `lat.md/`. |

Prettier skips Markdown, because the `lat.md/` files have their own layout rules.
