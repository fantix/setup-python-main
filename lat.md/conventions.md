# Conventions

Rules that every change to this repo follows, whoever or whatever writes it. Read them before your first commit.

## Plain English

Everything that gets committed is written in short, everyday English. That covers docs, code comments, commit messages, pull requests, log lines and error messages.

- Use common words and short sentences. Say what the thing does, then stop.
- Write the way you would explain it to a coworker. If a sentence sounds like a press release or a chatbot, rewrite it.
- Skip filler and hype. Words like "comprehensive", "robust", "seamless" and "leverage" add nothing.
- No emoji and no decoration. Use a list or a table only when it reads better than a sentence.
- A small example beats a long description.

Too much: "This module provides a robust mechanism for seamlessly resolving the target revision."

Better: "Finds the latest commit on CPython's main branch."

Talking with the repo owner can happen in any language. What lands in the repo is English.

## Nothing local or private

Nothing in a commit may point at one person's machine or at a private system. This repo is public.

Keep these out of files and commit messages:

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

## Keeping lat.md current

The files in `lat.md/` describe the project as it is today and why it is that way. They are not a changelog.

When a change adds or alters behavior, update the matching section in the same commit. Put design notes in a file named after the topic, and add that file to the index in [[lat.md/lat.md]].

The one exception is [[plan]]. It lists work that is still to do, and it gets deleted when that work is done.
