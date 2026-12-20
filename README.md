<p align="center"><img src="electron/icon/icon.png" width="128" alt="OLSSU icon" /></p>
<h1 align="center">OLSSU</h1>
<p align="center">Ols Systems Updates. Brings your own copy of a Notion template to the newest version, without moving your data.</p>

![OLSSU, the Discover screen](docs/screenshot.jpg)

> **Early version.** It's still being tested and isn't ready for customers yet. Template updates are locked until you release them (see below). Not affiliated with Notion.

## What it does

- **New versions.** Compares your copy with the new one and adds what's missing: databases, columns, formulas, buttons, automations and views. You see what changes first, and you can undo it.
- **Fixes.** Small updates for a formula or a view's filter.
- **Blocks.** Installs Notion custom blocks and connects them to your own databases.
- **What's left.** What the app can't do becomes a clear list, for you or for your AI.
- **Guide.** A short animated tour, and help behind the ? icon.

## Run it

You need a Mac and Node.js 22 or newer.

```sh
git clone https://github.com/olscontentcreation-tech/olssu.git
cd olssu
npm install
npm run app
```

`npm run mac` makes a real Mac app in `release/`. `node scripts/mac.mjs --share` makes `OLSSU.dmg` with the updates inside, for any copy of the template. A lock file in the app's data folder always wins, so a Mac with copies that must never change stays safe.

`npm run web` shows only the interface in a browser, with sample data. Without a catalog it's mostly empty.

## The catalog

This repository is only the app. Templates, updates and blocks come from a catalog: a folder or a web address you set in Settings. The Ols templates are paid products, so their content isn't in here and isn't covered by this license.

| File | What |
| --- | --- |
| `catalog.json` | The blocks, with `media/` and `packages/` |
| `updates.json` | `updates` are small fixes, `versions` are whole new versions |

## Template updates are locked

The app only changes the Notion pages listed in `electron/update-lock.json`. Without that file it changes none. To test on a copy of your own:

```json
{ "onlyThesePages": ["the id of your test page"] }
```

## How it works

| Path | What |
| --- | --- |
| `electron/core/version.mjs`, `upgrade.mjs` | Compare two copies, plan the steps, carry them out, undo them |
| `electron/core/template.mjs`, `views.mjs` | Single fixes for formulas and view filters |
| `electron/core/notionWindow.mjs`, `electron/page/kit.js` | A Notion window for what Notion's API can't do. You sign in there yourself, and the app never reads your password |
| `electron/core/handoff.mjs`, `aiserver.mjs` | The list for you or your AI. The local connection is off until you turn it on |
| `electron/core/install.mjs`, `publish.mjs` | Install blocks, and pack them for a catalog |
| `src/` | The interface, in React |

```sh
npm test
npm run check
```

## License

[MIT](LICENSE)
