# Repository rules

This repository is public-facing and must stay generic.

Never put information from anyone's machine or accounts into files, commit messages, or
pull request titles and bodies:

- usernames, or home and Windows user paths
- Firebot profile names
- email addresses
- Claude session links
- tokens, keys, or other secrets

Use environment variables (`%APPDATA%`, `%TEMP%`, `$HOME`) or placeholders instead.
Commit with a GitHub noreply email address.

## Specs

Start at `SPEC.md`. Change the spec first, then the test (named by requirement ID), then the code.
The `GEN-*` requirements override convenience.

```bash
npm test
npm run check:generic
```
