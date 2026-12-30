# Action

What the action does when a job runs it, step by step. The inputs and outputs are declared in [[action.yml]].

## Inputs and runner check

[[src/inputs.ts#readInputs]] reads the inputs first. It fails the step early when the action cannot run here.

The action builds on the runner it runs on, so [[src/inputs.ts#checkPlatform]] only accepts Linux on x64 and arm64, macOS on arm64 and Windows on x64. An `architecture` input must match the runner, since there are no cross builds. Leaving it empty means the runner architecture.

Inputs that pick a version, such as `python-version`, are not declared. GitHub warns about undeclared inputs, so we write no code for them.
