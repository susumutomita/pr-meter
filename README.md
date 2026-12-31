# PR Meter

[日本語](README.ja.md)

Enter a GitHub username to see one month of merged pull requests. You can share the result on X.

https://susumutomita.github.io/pr-meter/

- Monthly merged PRs, contributors, personal merged PRs and rollback rate
- Four metrics for the AI era: volume (merged PRs per person), speed (from opening to merging), stability (an estimated rollback rate) and AI share (PRs with AI traces)

It is plain HTML, CSS and JavaScript. There is no server, login or build step. The visitor's browser asks GitHub's public API directly.

## README badges

Count a username, press **README badge**, and copy the Markdown. The all-time badge updates by itself. The monthly badges stay on the month you counted. [Shields.io](https://shields.io/) draws the badges.

## How it counts

The page explains it under "How it counts". The counting is in `count.js`. Wording that changes is in `lang.js`, and fixed wording is in `index.html` (English) and `ja/index.html` (Japanese).

Without a login, GitHub allows 10 searches a minute and 1,000 results per search. To count everyone in few searches, the page excludes the people it has already found and searches again. When it reaches the limit, it waits and then continues. One person takes 8 to 20 searches, so a full result can take one to two minutes.

## Run it

```sh
npm start      # http://localhost:8000
npm test       # Node.js 22 or later, no packages needed
npm run bump   # before publishing: stops browsers mixing old and new files
```

## Publish it

Serve this folder as a static site. On GitHub Pages, choose the `main` branch and `/ (root)` under Settings > Pages.
