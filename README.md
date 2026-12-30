<div align="center">

<img src="website/logo.svg" width="68" height="68" alt="Citation Tracker">

# Citation Tracker

**Which paper just got cited?**

Follow public Google Scholar profiles in Chrome and see exactly which papers gained citations.

[Download v1.9.2](website/downloads/citation-tracker-1.9.2.zip) · [SHA-256](website/downloads/citation-tracker-1.9.2.zip.sha256) · [Website](https://jianchengpan.space/citation-tracker/) · [简体中文](README.zh-CN.md)

<img src="website/screenshots/workspace-en.png" width="960" alt="Full tab with profiles and recent gains alongside annual citations and impact metrics">

</div>

## Get started

1. Unzip the package into a folder you can keep, or use the `chrome/` folder in this repository.
2. Open `chrome://extensions` in Chrome. Enable **Developer mode**, choose **Load unpacked** and select the folder containing `manifest.json`.
3. Open Citation Tracker in the toolbar. Paste your public Scholar profile link or the ID after `user=`. Add other profiles if you like, separated by commas or new lines.
4. Choose **Save and sync**. The first successful sync records a baseline. Subsequent checks compare known papers by ID and create activity when their citation counts rise.

**Updating an unpacked installation?** Replace the files in the same folder and choose **Reload** in `chrome://extensions`. Keep the same folder path and Chrome profile. Uninstalling first can erase the local history.

You can also install the [Chrome Web Store edition](https://chromewebstore.google.com/detail/citation-tracker/fklkbgfognmpjiaflembdklibehgifkm). Its version can differ from the repository package. A separately loaded unpacked copy has its own data.

## Explore your library

| To find out | Where to look |
| --- | --- |
| What changed at the last check | Click a number in the overview for all tracked papers, papers with gains, or new citations. Use a profile's own counts to focus on that researcher. |
| What you have missed | Open an unread update directly from **Overview**. Mark a single update, a paper or the matching selection as read. |
| Which day saw the most gains | Select the last 7 or 30 days in **Activity**. Click a bar to filter by detection date. Use the star to focus on favorite papers. |
| How a paper has changed | Choose **By paper** in **Activity** to rank papers by gains in the current selection. Expand a paper to see each change, star it or copy its reference. |
| How to find and cite a paper | Press `/` and combine words from the title, authors, venue, year or profile. Browse matches with the up and down arrows. Escape returns to search. Use the copy icon for a plain-text reference using the supplied metadata. |
| How this year compares | Hover over a bar in **Overview** to see the count, then select it to open that year in **Insights**. You can also use the arrow keys. Stripes mark incomplete years. Year-over-year change uses consecutive completed years. |
| How two researchers compare | In **Insights**, select **Compare** and choose two profiles. Select a year or use the arrow keys for both counts. **Relative** scales each series to its own peak in the displayed period. An asterisk marks partial years and a dash marks missing counts. |
| How to change a photo | Click a portrait in **Overview** or **Settings → Profiles**. Choose Scholar, initials or a local photo. Set a color and up to two characters, or leave the text blank for automatic initials. Drop or paste a JPG, PNG or WebP file up to 10 MB. Drag or use the arrow keys to position it, zoom, rotate and save. |
| How to keep the results | Choose **Export CSV** in Papers or Activity. The download includes all matching rows, even those beyond the current page. **By paper** exports one row per paper. |

After marking updates as read or removing a star, choose **Undo** in the message within eight seconds. You can also press `⌘Z` or `Ctrl+Z` outside a text field. Hover over the message to pause its timer.

The compact popup measures 368 × 480. Use the bottom bar for Overview, Insights, Papers and Activity. Expand a profile for metrics and shortcuts, or open the full tab from the header to keep your current filters in a wider view.

In the top right, the house opens the project homepage, `</>` opens the GitHub repository, and the gear opens **Settings**.

- **Appearance** previews System, Light and Dark. Choose Indigo, Ocean, Forest, Violet, Berry or Graphite, switch between Compact and Roomy layouts, and show or hide photos. Reset affects only appearance. Fresh installations use Indigo and follow the system. Upgrades keep the selected color.
- **Profiles** accepts multiple links at once. Search tracked profiles, change your main profile or undo pending removals before saving.
- **General** sets the language, opening view, toolbar badge and sync interval. You can also see the next scheduled check here.

<p align="center">
  <img src="website/screenshots/blue-en@2x.png" width="42%" alt="Indigo in light mode">
  <img src="website/screenshots/violet-dark-en@2x.png" width="42%" alt="Violet in dark mode">
</p>

## Counts, coverage and privacy

- Auto sync runs every 30 minutes by default. You can also choose every 1, 3 or 6 hours or switch to Manual only. After Chrome restarts, a single check catches up on missed intervals. The toolbar can show your own citation total, an unread count or no badge.
- Net change across profiles also reflects decreases and changes in the publication list, so it can differ from the sum of positive gains on known papers. A shared paper is counted separately on each profile.
- Each check reads up to 500 papers per profile. When a check or a later page fails, older snapshots remain available and incomplete coverage is flagged. Paper reach is the cited share of the synced list.
- Activity retains up to 200 increases from the last 180 days. Timestamps record when the extension detected changes. Export periodically for longer records. CSV files are for analysis and cannot restore an installation.
- Profiles, paper snapshots, favorites, activity and preferences stay in `chrome.storage.local`. Opening the full tab passes filters and any open profile draft temporarily through `chrome.storage.session`. Session storage also keeps a temporary timestamp to suppress duplicate retries after verification. Confirming removal clears the local data for that profile.
- During sync the extension saves a 144×144 thumbnail of a matching public Scholar photo. It sends no cookies with photo requests and follows no redirects. The cache lasts 24 hours unless the photo version changes. A failed download keeps the previous photo. Initials stand in for missing photos.
- A custom picture is stored only as a cropped WebP thumbnail up to 160×160 pixels on this device. No image is uploaded and the Scholar profile stays unchanged. Sync preserves your choice. Save Scholar or Initials to remove the custom picture. Demo portraits are fictional and reset on reload.
- Refreshes contact `scholar.google.com` directly. Search runs locally until you choose to open an online Scholar search. Downloaded files can contain Scholar IDs and paper details.

## When a check fails

If you see **Unable to load saved data**, choose **Try again** to reread the local records without contacting Scholar. If the problem persists, reload the extension in `chrome://extensions`.

If Google requests verification, choose **Verify** or **Open Scholar** and complete the check in a normal tab. With auto sync enabled, the extension retries when the affected profile loads, even after the popup closes. It does not read verification content or store tab history. In Manual only mode, refresh after verification.

If Scholar limits requests (HTTP 429), the extension keeps the last data and pauses for at least 30 minutes, or longer if requested by Scholar. The popup shows when the next automatic check is expected. If access still fails, check the network, profile ID and public visibility.

## Development

Use Node.js 22 or later and Python 3. The extension has no runtime package dependencies. After changing `chrome/`, rebuild the archive before testing. Release tests compare packaged files with their sources.

```sh
npm run package
npm run check
npm test
npm run site
python3 -m http.server 8871 --bind 127.0.0.1
```

Open the [local website](http://127.0.0.1:8871/output/site/) or preview the compact popup in `output/citation-tracker-popup.html` and the full tab in `output/citation-tracker-demo.html` offline. All previews use fictional data.

Optional browser checks use Playwright and a Chromium build supporting `Extensions.loadUnpacked`. Set `PLAYWRIGHT_MODULE` and `CHROME_PATH` to override the module and executable paths. With the server running, use another terminal.

```sh
npm run test:browser -- --packaged
npm run test:upgrade
npm run test:site
npm run screenshots
```

The extension tests use disposable browser profiles and local Scholar fixtures to check automatic recovery and rate limits. The upgrade tests load v1.5.0, v1.6.0, v1.7.0, v1.8.0 and v1.9.0 separately, create data, then load the new package at the same path. The screenshot command refreshes bilingual previews for all six colors in `website/screenshots/`. Run `npm run site` again to include the new images.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE) · [CCF DDL Tracker](https://jianchengpan.space/ccf-ddl-tracker/)
