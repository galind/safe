# Install Safe

Safe is a personal watch catalogue. This package runs locally with Docker Compose. It can start without an internet connection. No sign-in screen is included. Everyone who can reach the app can view and change your watches, prices, serial numbers and photos. Keep it on a trusted network.

## First start

Choose the archive for your Docker host. Use the AMD64 package for an Intel or AMD 64-bit server and ARM64 for a 64-bit ARM server. Extract it into an empty directory on the host. From that directory, run

```sh
docker load -i image.tar
docker compose up -d --wait
```

Open [Safe](http://127.0.0.1:3080) on the host. Compose binds to loopback by default. From another machine you can use an SSH tunnel to the host or configure private access below.

## Private network access

For direct LAN access, set `SAFE_BIND` to the server's private interface address in a file named `.env` next to `compose.yaml`. You can also set `SAFE_PORT` to change the default port. Replace the sample address with the actual address of the server.

```ini
SAFE_BIND=192.168.1.25
SAFE_PORT=3080
```

Run `docker compose up -d --wait` to apply changes. Open the private address and port in your browser. The service uses HTTP. Keep the port closed to the public internet.

For a private HTTPS reverse proxy running on the same host, keep the loopback binding and proxy the entire site to port 3080. Set `APP_ORIGIN` to the exact browser origin in `.env`, for example `APP_ORIGIN=https://safe.home.arpa`. Allow request bodies up to 20 MiB. Forward all paths including `/api`. A mismatched origin will block saves.

## Keep the catalogue

One named Docker volume contains the SQLite database and processed photos. Keep using the same Compose project name and directory for upgrades. Don't delete its volumes. Safe stores a resized WebP copy of each photo and a thumbnail. Keep the originals separately.

Back up **before** changing images. These commands stop Safe briefly, write an archive in your home directory and restart it. The archive contains private, unencrypted data. Store it accordingly.

```sh
umask 077
backup="$HOME/safe-$(date +%Y%m%d-%H%M%S).tar"
docker compose stop safe &&
  docker compose run --rm --no-deps -T safe tar -C /data -cf - . > "$backup.part" &&
  tar -tf "$backup.part" ./safe.sqlite &&
  mv "$backup.part" "$backup" &&
  echo "Saved $backup"
docker compose start safe
```

Check that Safe restarted and the command printed `Saved` with the archive path. If it didn't, stop before upgrading. A `.part` file may be incomplete or missing the database.

To test recovery, use a fresh project name and a different port. Set `backup` to your own trusted archive. Run these commands next to the original Compose file. This starts an isolated copy on the host at port 3081.

```sh
restore_project="safe-restore-$(date +%Y%m%d-%H%M%S)"
docker compose -p "$restore_project" run --rm --no-deps -T safe tar -C /data -xf - < "$backup" &&
  SAFE_BIND=127.0.0.1 SAFE_PORT=3081 APP_ORIGIN='' docker compose -p "$restore_project" up -d --wait
```

Check watch details and photos at [the restored copy](http://127.0.0.1:3081) before changing any existing installation. Run `docker compose -p "$restore_project" down` when done. The restored volume remains available under that project name.

To upgrade, load the replacement image and run `docker compose up -d --force-recreate --wait` from the same directory with the same project name. Preserve your `.env` and your previous backup.

### Upgrading to Home and sale tracking

The root address now opens Home. Bookmark `/collection` to open the gallery directly. Home shows financial figures by default. **Hide prices** hides Finances on Home and prices on watch details in the current tab. The editor still shows price fields.

Existing Archive records count as previously owned. Their sale fields start empty. Open **Edit watch → Sale** to add any known details. Safe keeps existing purchase prices, sellers, photo links and record revisions. Reload any tabs left open during the upgrade before editing.

### Upgrading from the free-text price field

On first start, Safe converts recognizable prices marked `EUR` or `€` to integer cents. For example, `9.500 EUR` becomes `9.500,00 €`. If the currency is missing, the price is in another currency or the amount is unclear, Safe leaves the euro price blank and keeps the original text in **Notes** under “Original purchase price”.

Safe also moves provenance, retired specifications and unrecognized measurements into **Notes**. Existing condition, box and papers values remain selectable on their original watch. To return to the older version, restore the backup taken before the upgrade.
