# Safe

Safe is a personal watch catalogue for a trusted home network. Each watch has its own record, so you can keep two examples of the same reference with different histories. Start with a brand and model. The rest is optional.

![Safe Home showing the ownership history and finances of a sample collection](docs/home.png)

[Home on a phone](docs/home-phone.png) · [Collection gallery](docs/desktop.png) · [Watch details](docs/details.png) · [Phone collection](docs/phone.png) · [Empty wishlist](docs/wishlist.png) · [Installation, backup and recovery](docs/INSTALL.md)

## Run with Docker Compose

If you have the source tree, run this from its root.

```sh
docker compose up -d --build --wait
```

Open [Safe on this host](http://127.0.0.1:3080). To install from an offline package instead, follow [the package instructions](docs/INSTALL.md). No registry account is needed.

To use a published image on Linux AMD64 or ARM64, copy only [compose.yaml](compose.yaml) into the installation directory. Set `SAFE_IMAGE` in the adjacent `.env` file to a [published version](https://github.com/galind/safe/pkgs/container/safe) such as `ghcr.io/galind/safe:0.1.0` once available. Pull the image explicitly before starting Safe.

```sh
docker compose pull --policy always safe
docker compose up -d --no-build --wait
```

**Safe has no sign-in screen.** Anyone with access can read and modify the entire collection. The default binding is loopback. Keep the service private. The app does not encrypt the database or backups. Use a protected storage volume and keep separate copies of original photos.

## Read the dashboard

Home at `/` summarizes the collection without loading watch photos. **Owned now** counts the watches in Collection. **Average watch age** uses the current year minus each of their known production years. Enter a four-digit year to include it. Approximate dates, ranges and future years stay out of the average. Wishlist never contributes to the dashboard.

Select a year to see months. Tap or click either chart, use the arrows below the line or focus a chart and use the arrow keys, Home and End. The two charts and the activity list follow the same period. Open an activity to see the watch and use Back to return.

- **Pieces owned** changes on purchase and sale dates. The line needs a purchase date and, for an archived watch, a sale date. The end count is the balance at the end of the selected period, through today for the current period. Same-day changes are grouped. Safe never substitutes the date you entered or edited a record.
- **Bought**, **Sold** and **Net change** use all dated transactions, even if the other date is missing. In that case the line covers fewer watches and its change can differ from the net activity. Cash flow bars use transactions with both a date and a price.
- **Collection cost** is the purchase cost of watches you still hold. **Total paid** includes archived purchases too. Both use recorded prices, including those without dates. Safe does not estimate market value.
- **Net cash spent** subtracts sale proceeds from total paid. **Realized gain / loss** sums sale price minus purchase price for archived watches with both prices. Missing amounts are unknown. Safe shows coverage for incomplete totals, a dash when a needed amount is unavailable and zero for a recorded zero or an empty category.

Prices appear by default. **Hide prices** hides money, financial labels and the cash flow chart on Home for this tab, including across reloads. Watch details and editors still show prices.

## Use the catalogue

- Bookmark a section at `/collection`, `/wishlist` or `/archive`. Open a watch in a new tab or copy its `/watches/<id>` link. The link still works when you rename the watch or move it to another section.
- Back and Forward remember your place, including the search on each list. Search text stays out of copied links. From a full-size photo, Back returns to the watch in one step, even after you browse several photos.
- Add and edit forms have their own paths, such as `/wishlist/new` and `/watches/<id>/edit`. Reopening a link starts with a blank form or the last saved details. Unsaved changes and pending uploads are local to the open form.
- Choose **Collection**, **Wishlist** or **Archive**. Use the add button in the center of an empty section or **Add watch** in the header. Each watch starts in the selected section. Only brand and model are required. To move a watch, open its details and change the section.
- Use the sort control beside Search to order the gallery or phone list by date, brand or production year. The date is **Purchase date** in Collection, **Date added** in Wishlist and **Sale date** in Archive. Each section starts with the newest dates first and remembers your choice in this browser.
- Missing dates and years sort last in either direction. Production year uses the first four-digit year, so `1930s` sorts with 1930 and `c. 1988` with 1988. Watches are numbered in the selected order before search filters the list.
- Add a reference and production year if known. **Specifications** contains case material, diameter and lug width. **Ownership** contains purchase date, price, seller, serial number, condition at purchase, box and papers. Use **Notes** for provenance and other details.
- Start typing a brand, case material or seller to search across all three sections. Choose a suggestion or type a new value and save the watch. Safe ignores differences in capitalization and spacing when matching options. Custom options stay available while a watch uses them.
- Enter purchase and sale prices in euros. For example, `9500,50` and `9.500,50` both display as `9.500,50 €`. Safe stores the amount in whole cents. Leave the price blank when unknown. Serial numbers only appear in the detail view and editor.
- Add up to 12 JPEG, PNG or WebP still photos per watch. Each upload can be up to 20 MiB and 64 megapixels. The first successful upload becomes the cover. Open any other photo and choose **Set as cover**. Click the large photo to see it full size. Use arrow keys to navigate and Escape to close.
- Use the search button or press `/` to filter the current section by brand, model, reference, year or case material. Search stays in the browser.
- Safe starts with an empty database. A watch without a photo shows a watch icon in the list. Open the watch and select **Add photos** to add its first photo.
- Watch details save before photo uploads. If one fails, the watch and earlier uploads are kept. Add the remaining photos from the watch. If an initial save loses its response, retry within the same form to avoid duplicates. Concurrent edits are checked against the saved revision.
- Choose **Archive** on a watch you used to own, or add it directly at `/archive/new`. Enter any known **Sale date**, **Sale price** and **Sold via** (platform, shop or place). The original **Seller** stays separate. A sale can be on the purchase date or later, through today. Cancel leaves the watch unchanged. Use **Edit → Sale** to complete or correct it later.
- Each record represents one period of ownership. Moving out of Archive asks for confirmation before clearing sale details. To preserve an earlier sale when you buy a watch again, add a new record. Deleting permanently removes the record and its photos.

## Storage

A single Node process serves the UI and same-origin API. The SQLite database includes processed WebP images up to 2560 pixels on the long edge and 640-pixel thumbnails. Photo orientation is applied and embedded metadata is removed. Compose uses a named volume mounted at `/data`. Take a [stopped-volume backup](docs/INSTALL.md#keep-the-catalogue) before upgrades.

## Develop locally

Use Node 24 with its bundled npm. For a first run, start with an empty data directory.

```sh
npm ci
npm run build
npm start
```

Open [the local app](http://127.0.0.1:3000). By default the server uses `HOST=127.0.0.1`, `PORT=3000` and `DATA_DIR=./data`. Set `APP_ORIGIN` for a reverse proxy as described in the installation guide.

For UI changes, run `npm run build -- --watch` in a second terminal and refresh the browser after each build. Restart the server after server changes.

In T3 Code, import the actions from `t3.json` under **Settings → Projects → Actions**. **Setup** runs `npm ci` in each new worktree. **Dev** builds Safe and prints its local URL. Each worktree gets a free port and a separate catalogue in `.tmp/dev`. Use sample data here because deleting the worktree removes that catalogue. Stop **Dev** before **Check** rebuilds the same UI.

Run `npm test` for the calculation, server and release tests. For the full suite, install the browsers once with `npm run browsers`, then run `npm run check`. It checks formatting and types, runs those tests and calls `npm run test:e2e`, which builds the UI before testing it on desktop Chromium and phone WebKit. Tests use temporary databases and a [sample photo](docs/artwork.md).

Run `npm run test:container` with Docker running for disposable Compose projects that check non-root execution, persistence and a photo restore.

Use `npm run package` on a Docker builder that supports both Linux AMD64 and ARM64, a multi-platform local image store and platform-specific image saves. This creates private offline archives in `packages/` without pushing anything. The app's npm private flag prevents accidental npm publication. It does not set Git repository visibility.

## Checks and releases

[Check Safe](.github/workflows/check.yml) runs the full suite and two native Docker smoke tests on pull requests and pushes to `main`. You can also run it manually from Actions. Merging a PR does not publish an image or change a running installation.

The Git tag is the only release version. Choose a new version higher than the previous stable tags. From a clean checkout of the reviewed `main` branch, replace `v1.2.3` below with your tag and run

```sh
git pull --ff-only origin main
git tag v1.2.3
git push origin refs/tags/v1.2.3
```

[Publish Safe](.github/workflows/publish.yml) validates new tags before building. Use a lowercase `v` and exactly three dot-separated decimal numbers. Zero is allowed, but leading zeros, prerelease suffixes and build metadata are rejected. Both lightweight and annotated tags work. A failed check stops publication and leaves the Git tag in place.

The tag must point to the tip of `main` and remain the highest stable tag on that history through the publishing check. For example, `v1.2.3` supplies the version label for both native builds and produces `ghcr.io/galind/safe:1.2.3`. Only the publisher can write packages. It combines the two tested images by digest, verifies the version, then updates `latest`. The run summary records the digest for pinning an installation. Non-release checks label their local images `dev`.

On the first release, check the [GHCR package visibility](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) and make the package public before testing a signed-out pull. GitHub release notes and deployment are separate manual steps. If publication is interrupted, rerun the failed job while its artifacts are available for one day. If the version conflicts or `main` has advanced, cut a new version instead of moving a tag.
