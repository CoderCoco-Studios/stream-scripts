# Firebot quiz

A startup script that posts a trivia question in chat every so often, with hints, and gives
leaderboard points to the first viewer to answer it, more for a faster answer. True/false and pick-one
questions give each viewer one guess in a short window and pay everyone who was right, by how fast. Viewers can redeem
channel points, on rewards the script creates, for a question from a category they choose. Questions
come from the free Open Trivia Database and from questions you add in the Quiz section of the Stream Scripts page. An optional small model on your own computer, through Ollama, can also decide which trivia questions need their options posted; see the setup guide. Requires Firebot v5.67
or later and the leaderboard service, which records the points.

Setup guide: [https://coder-coco.mintlify.app/stream-scripts/quiz](https://coder-coco.mintlify.app/stream-scripts/quiz) (legacy site: [https://codercoco-studios.github.io/stream-scripts/quiz/](https://codercoco-studios.github.io/stream-scripts/quiz/))

## Build

```bash
npm install
```

```bash
npm run build
```

Set `STREAM_SCRIPTS_VERSION` to stamp a version on the script, as a release does; without it the script reports `0.0.0-dev`.

The output is `dist/quiz.js`. On Firebot 5.67 and later the installer registers it as a startup
script; the setup guide covers adding it by hand.

## Logs

This script writes its own daily log file to `stream-scripts-logs` in the profile's `script-data` folder, and passes warnings and errors to Firebot's log. See the [troubleshooting page](../../mintlify/troubleshooting.mdx).
