# Finite Scroll by Volition

Volition breaks supported feeds into batches on Instagram, Facebook, YouTube, LinkedIn, and Reddit. Depending on the page, the first batch is visible immediately or starts behind **Show posts** or **Show videos**. **View more** reveals another batch, typically 12 items.

Waits are tracked separately by site and surface. The first three requests are immediate. The delay then increases by five seconds every three requests and starts over at local midnight.

The toolbar popup shows the next wait and, if enabled, daily usage stats. Open **How it counts** to turn usage recording on or off. See the [privacy policy](PRIVACY.md) for what the extension stores.

## Install or test locally

1. Open the Chrome or Edge extensions page and enable **Developer mode**.
2. Choose **Load unpacked** and select this project’s `extension` directory.
3. Refresh any already-open supported site tabs. Use **Reload** on the extension card after changing local files.

The extension requests access to the five supported sites so it can apply the feed controls. It uses browser storage for preferences and local state. It uses active-tab access to choose the matching dashboard panel when you open the popup.

## Build the store package

Run `npm run package` from the repository root. It creates `finite-scroll-extension.zip` with `manifest.json` at the archive root. The archive contains the extension files only.

Run `npm test` for unit checks. The Chromium fixture suites are `test:browser`, `test:facebook`, `test:youtube`, `test:linkedin`, `test:reddit`, and `test:usage`. The `test:edge` smoke test uses public site pages in a disposable Edge profile and depends on their availability.

If Cold Turkey closes disposable profiles on your machine, set `VOLITION_EDGE_COLD_TURKEY_DIR` to the installed **Edge** extension version directory containing its `manifest.json`. Both the fixture suites and `test:edge` then load Cold Turkey alongside Volition in Edge.
