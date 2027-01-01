# Safe

Safe is a personal watch catalogue for a trusted home network. Each watch has its own record, so you can keep two examples of the same reference with different histories. Start with a brand and model. The rest is optional.

![Safe on desktop, showing a sample collection](docs/desktop.png)

[Watch details](docs/details.png) · [Phone collection](docs/phone.png) · [Installation, backup and recovery](docs/INSTALL.md)

## Run with Docker Compose

If you have the source tree, run this from its root.

```sh
docker compose up -d --build --wait
```

Open [Safe on this host](http://127.0.0.1:3080). To install from an offline package instead, follow [the package instructions](docs/INSTALL.md). No registry account is needed.

**Safe has no sign-in screen.** Anyone with access can read and modify the entire collection. The default binding is loopback. Keep the service private. The app does not encrypt the database or backups. Use a protected storage volume and keep separate copies of original photos.

## Use the catalogue

- Choose **Collection**, **Wishlist** or **Archive**. In an empty section, enter a brand and model or **open the full editor** to add more details. Use **Add watch** for later entries. Moving a watch between sections preserves its record, photos and notes.
- Each section numbers its drawers from newest to oldest. A number marks a position in the section and stays the same while you search.
- Add a reference, production year, case measurements, movement details, dial and strap. The **Ownership** section includes the serial number, purchase, box, papers and provenance. Prices and serial numbers only appear in the detail view and editor.
- Add up to 12 JPEG, PNG or WebP still photos per watch. Each upload can be up to 20 MiB and 64 megapixels. The first successful upload becomes the cover. Open any other photo and choose **Set as cover**. Click the large photo to see it full size. Use arrow keys to navigate and Escape to close.
- Use the search button or press `/` to filter the current section by brand, model, reference, year, calibre, movement type, dial or case material. Search stays in the browser.
- A watch without a photo shows a [decorative illustration](docs/artwork.md) until you add a photo. Safe starts with an empty database.
- Watch details save before photo uploads. If one fails, the watch and earlier uploads are kept. Add the remaining photos from the watch. If an initial save loses its response, retry within the same form to avoid duplicates. Concurrent edits are checked against the saved revision.
- Archive a watch to keep its history. Deleting a watch permanently removes its record and photos.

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

Run `npm test` for the server tests. For the full suite, install the browsers once with `npm run browsers`, then run `npm run check`. It checks formatting and types, runs the server tests and calls `npm run test:e2e`, which builds the UI before testing it on desktop Chromium and phone WebKit. All test databases use temporary directories.

Run `npm run test:container` with Docker running for disposable Compose projects that check non-root execution, persistence and a photo restore.

Use `npm run package` on a Docker builder that supports both Linux AMD64 and ARM64, a multi-platform local image store and platform-specific image saves. This creates private offline archives in `packages/` without pushing anything. The app's npm private flag prevents accidental npm publication. It does not set Git repository visibility.
