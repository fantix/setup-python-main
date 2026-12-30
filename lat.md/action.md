# Action

What the action does when a job runs it, step by step. The inputs and outputs are declared in [[action.yml]].

## Inputs and runner check

[[src/inputs.ts#readInputs]] reads the inputs first. It fails the step early when the action cannot run here.

The action builds on the runner it runs on, so [[src/inputs.ts#checkPlatform]] only accepts Linux on x64 and arm64, macOS on arm64 and Windows on x64. An `architecture` input must match the runner, since there are no cross builds. Leaving it empty means the runner architecture.

Inputs that pick a version, such as `python-version`, are not declared. GitHub warns about undeclared inputs, so we write no code for them.

## Finding the commit

[[src/commit.ts#findCommit]] finds the commit to build and sets the `commit` output. Every run asks again, so it always builds the latest commit.

It asks the GitHub API for the head of `main` in `python/cpython` first, with a 10-second timeout. It sends the `token` input only when the workflow runs on github.com. If the API fails, for example with a rate limit, it falls back to `git ls-remote`, which needs no token.

Tests can pin the commit with the `SETUP_PYTHON_MAIN_COMMIT` variable, see [[src/commit.ts#PIN_VARIABLE]]. It takes a full hash only. It is not a documented input. The end-to-end workflow sets it from its optional `commit` input, for days when `main` does not build.
