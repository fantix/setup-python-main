# Conventions

Rules that every change to this repo follows, whoever or whatever writes it. Read them before your first commit.

## Plain English

Everything that gets committed or posted on GitHub is written in short, everyday English. That covers docs, code comments, commit messages, pull requests, review comments, log lines and error messages.

- Use common words and short sentences. Say what the thing does, then stop.
- Write the way you would explain it to a coworker. If a sentence sounds like a press release or a chatbot, rewrite it.
- Skip filler and hype. Words like "comprehensive", "robust", "seamless" and "leverage" add nothing.
- No emoji and no decoration. Use a list or a table only when it reads better than a sentence.
- A small example beats a long description.

Too much: "This module provides a robust mechanism for seamlessly resolving the target revision."

Better: "Finds the latest commit on CPython's main branch."

Talking with the repo owner can happen in any language. What lands in the repo is English.

## Nothing local or private

Nothing in a commit, a pull request or a review comment may point at one person's machine or at a private system. This repo is public.

Keep these out of files, commit messages and anything posted on GitHub:

- absolute paths from a dev machine, such as a home folder or a path with a user name in it
- host names, internal URLs, and the names of private repos or projects
- tokens, keys and passwords, even expired ones
- editor, IDE and agent session files and settings
- text copied from chats or private documents

Use paths relative to the repo root, public URLs, and GitHub-hosted runners in examples. Tool settings that hold local paths stay in `.gitignore`. Read `git diff --cached` before each commit and look for anything from the list above.

## Small commits

One commit does one thing and leaves the repo in a working state.

- Keep the subject line short and in the imperative: "Add the Linux build".
- Add a body only when the reason is not clear from the diff.
- Code, tests and the matching `lat.md/` change go in the same commit.
- `lat check` must pass before you commit.
- The history on `main` shows what changed, not how we got there.

## Tests

Tests pin down what the action does, so that a later change cannot break it without anyone noticing. They are the safety net: if some code turns out sloppy, the behavior still holds.

- A change that adds or alters behavior comes with tests for it.
- Fix a bug by first writing a test that fails because of it.
- Do not weaken or remove a test to get a change through. If the expected behavior really changed, change the test and say why in the commit message.
- Run the checks that CI runs before you push. After a push, look at CI on GitHub. A red `main` gets fixed before anything else.

## Review before you push

Every change is read by an independent reviewer before it is pushed. An agent starts a fresh subagent for this, one that has not seen how the change was made.

1. Finish the change and run the checks that CI runs.
2. Give the reviewer the task and the diff, not your reasoning or your conclusions. Ask for bugs, missing tests, broken rules from this file, and anything that does not fit the design. The reviewer only reports. It does not change files.
3. Weigh each finding. Fix the real problems. Skip findings that are wrong or not worth it, and be able to say why.
4. If a fix changed a lot, have it reviewed again.
5. Push.

Review fixes do not need their own commits. Fold each one into the commit it belongs to, unless the fix tells a later reader something useful when it stands alone.

## Pull requests

A change can go through a pull request when that helps: when CI should check it on GitHub before it lands on `main`, or when the review is worth keeping. A small change can go straight to `main` after the review above.

A pull request does not skip the review. Every push to its branch is reviewed first, as above. What differs is what happens with the findings.

- Most reviews are not worth keeping. Fix the problems, then push.
- Keep a review on record when a later reader would learn something from it, such as a real bug that was caught or a design choice that was argued out. Then push the branch as it was reviewed, post the review on the pull request, and make each fix its own commit, so that the review and the fix can be read side by side.
- Anything local or private is always fixed before the push.
- GitHub does not let authors approve their own pull request. Post the review as a comment, for example with `gh pr review --comment --body "..."`.
- Once the pull request is open, add commits instead of rewriting the branch. The squash merge cleans up.
- Repeat review and fix until a round finds nothing that needs a fix and CI is green.
- Merge with a squash merge and write the commit message yourself, for example with `gh pr merge --squash --subject "..." --body "..."`. GitHub's default message lists every commit of the pull request. Say briefly what the change does in its final form and leave out the back and forth.

## Keeping lat.md current

The files in `lat.md/` describe the project as it is today and why it is that way. They are not a changelog.

When a change adds or alters behavior, update the matching section in the same commit. Put design notes in a file named after the topic, and add that file to the index in [[lat.md/lat.md]].

The one exception is [[plan]]. It lists work that is still to do, and it gets deleted when that work is done.
