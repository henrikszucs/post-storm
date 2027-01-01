# Post Storm

Desktop application for sending newsletters, built with [Electron](https://www.electronjs.org/) and [Beer CSS](https://www.beercss.com/). It is a rework of an older application, whose source is in `archive/`.

## Getting started

You need Node.js 22.12 or newer.

```
npm install
npm start
```

The first `npm start` also downloads the Electron binary.

| Command | What it does |
| --- | --- |
| `npm start` | Runs the application from source, F12 opens DevTools |
| `npm run build` | Minifies the scripts with UglifyJS and packages the application into `dist/` |
| `npm test` | Runs the tests |

## Layout

| Path | Contents |
| --- | --- |
| `src/electron/` | Electron main process |
| `src/client/` | User interface |
| `src/client/common/` | Used by every part: database, texts, messages and paging |
| `src/client/settings/` | Settings and connections |
| `src/client/jobs/` | List of jobs and the page of a job |
| `src/client/recipients/` | Recipients step of a job, including CSV files |
| `src/client/letter/` | Message step of a job: subject, placeholders, images and attachments |
| `src/client/editor/` | Text editor of the message: toolbar, links, images and pasting |
| `src/client/sending/` | Status step of a job: sending and its results |
| `src/client/languages/` | Texts of the user interface, one file for each language |
| `src/client/libs/` | Libraries: Beer CSS 5.0.4 with [material-dynamic-colors](https://github.com/leonardorafael/material-dynamic-colors) 1.2.0 for its color themes, [Squire](https://github.com/neilj/Squire) 2.4.11 for writing messages, and [easy-idb](https://github.com/henrikszucs/easy-idb) 1.0.1 |
| `src/build.js` | Build script |
| `test/` | Tests |
| `docs/plans/` | Plans |
| `archive/resources/app/` | Source of the old application, for reference |

The rest of the old application is the stock Electron 28 runtime. It is not in the repository because its executable is larger than GitHub's 100 MB file limit.
