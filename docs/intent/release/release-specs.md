# Release specs

- [x] **REL-001**: When a pull request is opened or commits are pushed to `main`, CI shall typecheck, build and test on Linux and Windows.
- [x] **REL-002**: When a `v*` tag is pushed, the release workflow shall package the built scripts, `install.ps1` and a `VERSION` file holding the tag as `stream-scripts.zip`.
- [x] **REL-003**: When packaging succeeds, the release workflow shall publish a GitHub release for the tag with `stream-scripts.zip` and `install.cmd`.
