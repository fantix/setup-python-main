Design notes for setup-python-main: what the project does and why. Managed by [lat.md](https://www.npmjs.com/package/lat.md). Install the `lat` command with `npm i -g lat.md` and run `lat --help`.

setup-python-main is a GitHub Action that works like [actions/setup-python](https://github.com/actions/setup-python), but always builds CPython from the latest commit on its `main` branch.

- [[conventions]]: rules for every change, such as plain English, nothing local or private, small commits, tests, review before a push
- [[action]]: what the action does when a job runs it
- [[development]]: how the code is laid out and which commands build and check it
- [[tests]]: the test specs, one per test, which together list what the action promises
- [[plan]]: the design and the steps still to do; deleted once the work is done
