<p align="center"><img src="electron/icon/icon.png" width="128" alt="OLSSU icon" /></p>
<h1 align="center">OLSSU</h1>
<p align="center">Ols Systems Updates. Brings your own copy of a Notion template to the newest version, without moving your data.</p>

![OLSSU, the Discover screen](docs/screenshot.jpg)

<p align="center"><a href="https://github.com/olscontentcreation-tech/olssu/releases/download/v0.1.0/OLSSU.dmg"><b>Download for Mac</b></a> (Apple chip, 132 MB) · <a href="https://github.com/olscontentcreation-tech/olssu/releases/download/v0.1.0/OLSSU-Windows.zip"><b>Download for Windows</b></a> (64-bit test build)</p>

> **Test version.** Make a backup of your template before you update it: in Notion, open the page, press ••• and choose Duplicate. Not affiliated with Notion.

## Install

1. Open `OLSSU.dmg` and drag OLSSU into Applications.
2. Open it. Your Mac says it can't check the app. Press Done.
3. Open System Settings > Privacy & Security, scroll down and press **Open Anyway** next to OLSSU.

You need a Mac with an Apple chip (M1 or newer), Notion set to English, and your own copy of SB7 with Game Mode. Without a copy of the template there's nothing to update.

If something goes wrong, press **Copy report** in the app and send it to Ols. It has no pages or data from your Notion.

### Windows

1. Unzip `OLSSU-Windows.zip` and open `OLSSU.exe`.
2. Windows says "Windows protected your PC". Press **More info**, then **Run anyway**.
3. Node.js, npm and the Notion CLI are included. Choose Continue and sign in to the workspace containing your template.

`npm run win` makes the Windows app from a Mac. `node scripts/win.mjs --share` makes `OLSSU-Windows.zip` with the updates inside.

## What it does

- **New versions.** Compares your copy with the new one and adds what's missing: databases, columns, formulas, buttons, automations and views. You see what changes first, and you can undo it.
- **Fixes.** Small updates for a formula or a view's filter.
- **Blocks.** Installs Notion custom blocks and connects them to your own databases.
- **What's left.** What the app can't do becomes a clear list, for you or for your AI.
- **Guide.** A short animated tour, and help behind the ? icon.

## Run it from the code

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

This repository is only the app. Templates, updates and blocks come from a catalog: a folder or a web address you set in Settings. The download has the SB7 updates inside. They belong to the SB7 template, a paid product, so they aren't in this code and the license doesn't cover them.

| File | What |
| --- | --- |
| `catalog.json` | The blocks, with `media/` and `packages/` |
| `updates.json` | `updates` are small fixes, `versions` are whole new versions |

## The lock

The download works on any copy of the template. Run from the code, the app only changes the Notion pages listed in `electron/update-lock.json`. Without that file it changes none. To test on a copy of your own:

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
