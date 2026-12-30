# Changelog

## 1.9.2 — 2026-12-30

- Move the project homepage and GitHub repository links from General settings to the top right of the popup and full tab.

## 1.9.1 — 2026-12-30

- Save profile portraits directly in extension storage, including after an in-place update with the older worker still running. Coordinate edits across windows and profile removals.
- Reduce image dimensions when transparent photos exceed the thumbnail budget. Retry with a smaller image if storage is nearly full. Leave the previous photo intact on failure.

## 1.9.0 — 2026-12-30

- Choose a Scholar photo, initials or a local image for each profile. Personalize initials with up to two characters and a color. Paste or drop photos and adjust the crop, zoom and rotation. Only the cropped thumbnail stays in local storage. No new permissions are required.
- Keep custom portraits across syncs and show changes in open tabs. Fetch higher-resolution Scholar thumbnails and keep the previous photo when the new download fails.
- Hover over the overview chart or use the arrow keys to preview a year, then open it in Insights.
- Compare annual citation counts and relative trends for two profiles. Inspect both values by year with the pointer or keyboard. Gaps and partial years are marked, and opening the full tab keeps the selection.
- Update the English and Chinese demos, privacy notes and upgrade tests, including an upgrade from 1.8.0.

## 1.8.0 — 2026-12-29

- Shrink the default popup to 368 × 480, keep navigation at the bottom and put metrics and shortcuts inside expandable profile rows. Switch between annual counts and the radar chart on small screens.
- Split Settings into Appearance, Profiles and General. Preview themes, change density, hide photos, search tracked profiles, change the main profile and undo a pending removal. Keep drafts and filters when opening the full tab.
- Choose a default view, toolbar badge and sync interval. Default auto sync checks every 30 minutes and catches up once after a missed interval. Manual only disables scheduled and profile-triggered checks.
- When a Google check interrupts auto sync, open the affected profile and complete any verification in the browser. Loading that profile resumes pending checks even if the popup has closed. Retain recent successful results and respect rate limits across browser restarts.
- Update the bilingual previews and offline examples. Verify upgrades from 1.5.0, 1.6.0 and 1.7.0. Extension permissions are unchanged.

## 1.7.0 — 2026-12-29

- Choose Indigo, Ocean, Forest, Violet, Berry or Graphite independently of System, Light or Dark appearance. New installations start in Indigo. Existing color preferences survive upgrades.
- Match the toolbar badge to the selected accent, abbreviate large totals in the chosen language and label saved totals after a failed check.
- Show public Scholar profile photos when available. Cache small thumbnails locally, use initials for missing photos and remove cached images with their profiles. No new extension permissions are required.
- Open unread updates from the overview. Filter by detection day, rank papers by cumulative gains and expand a paper to see the individual checks. CSV exports follow the active selection and grouping.
- Star papers and copy references from an update. Undo marking updates as read or removing a star with the footer button, Ctrl+Z or ⌘Z.
- Highlight search terms, move between papers with the keyboard and resume reading after switching tabs. Retry a failed local read without contacting Scholar.
- Update the bilingual site, offline example and release checks across six colors, two languages and both appearances. Test in-place upgrades from 1.5.0 and 1.6.0.

## 1.6.0 — 2026-12-29

- Start with a blank profile editor on a new installation. Accept public Scholar links and IDs, remove duplicates and confirm removals. Preserve existing installations and their baselines.
- Refresh the popup, icons, Forest and Graphite themes, and add a responsive full tab that carries over the current filters. Inspect exact annual counts with the keyboard or pointer.
- Add paper favorites, multi-term search, filters for recent gains, per-paper history and CSV exports of all matching results.
- Keep new activity unread across quiet checks. Filter by profile, starred papers, unread status or time range, and mark individual updates or the matching selection as read.
- Keep previously saved papers when a page is incomplete, protect edits during in-flight refreshes and preserve the last successful sync time after failures.
- Add a bilingual interactive website demo, a portable offline preview and browser checks for the packaged extension, upgrades and large libraries. Extension permissions are unchanged.

## 1.5.0 — 2026-10-01

- Add English and Simplified Chinese interfaces, localized extension metadata, and saved language preferences. Preserve product names, standard metrics, and original paper metadata.
- Add Forest and Graphite themes with distinct summary/profile layouts, system light/dark appearance, and saved theme preferences.
- Bundle Roboto and Noto Sans SC for offline use, and refresh icons, controls, spacing, and numeric alignment.
- Compare consecutive completed years for year-over-year changes and momentum; keep cached partial years excluded until refreshed.
- Explain the cited share of synced papers and preserve expanded radar help when switching language.
- Update the bilingual website with actual theme screenshots, a theme comparison, installation instructions, and a v1.5.0 package.

## 1.4.0 — 2026-08-24

- Add annual Google Scholar citation trends and an impact radar.
