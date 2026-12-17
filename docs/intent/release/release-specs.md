# Release specs

- [x] **REL-001**: When a pull request is opened or commits are pushed to `main`, CI shall typecheck and build the web UI package, then typecheck and build every script folder under `firebot/`, and run the tests, on Linux and Windows.
- [x] **REL-002**: When a release runs, the release workflow shall package the built scripts and the Firebot setup files of every folder under `firebot/`, `install.ps1` and a `VERSION` file holding the release version as `stream-scripts.zip`.
- [x] **REL-003**: When packaging succeeds, the release workflow shall tag the verified commit with the release version and publish a GitHub release with `stream-scripts.zip`, `install.cmd` and each Firebot setup file.
- [x] **REL-004**: If the tests or the generic check fail for the commit being released, then the release workflow shall not publish.
- [x] **REL-005**: If the commit being released is not on `main`, then the release workflow shall not publish.
- [x] **REL-006**: When a `v*` tag already exists, the release workflow shall take the next version from git-cliff, using the commit messages for `auto` and the chosen level for `major`, `minor` or `patch`.
- [x] **REL-007**: When no `v*` tag exists, the release workflow shall release `v0.1.0` whatever bump is chosen.
- [x] **REL-008**: If no commit since the latest tag would raise the version, then the release workflow shall fail without publishing.
- [x] **REL-009**: When a release is published, its notes shall hold an AI-written summary above the full changelog in a collapsed section.
- [x] **REL-010**: If the AI summary cannot be produced, then the release workflow shall publish with a placeholder in place of the summary.
- [x] **REL-011**: The job that runs the AI summary shall hold no token that can write to the repository.
- [x] **REL-012**: The release workflow shall run only when started by hand.
- [x] **REL-013**: When the release workflow builds the scripts, it shall pass the release version without its leading `v` to every build as `STREAM_SCRIPTS_VERSION`.
- [x] **REL-014**: When a script is built with `STREAM_SCRIPTS_VERSION` set, the bundled script shall report that value as the `version` in its Firebot script manifest.
- [x] **REL-015**: When a script is built without `STREAM_SCRIPTS_VERSION`, the bundled script shall report `0.0.0-dev` as its manifest version.
