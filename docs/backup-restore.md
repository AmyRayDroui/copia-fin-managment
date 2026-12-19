# Backups and restore

Two layers: **nightly `pg_dump` to S3** (logical, restorable anywhere) and **Lightsail snapshots**
(whole-disk, fast full recovery). Neither has been run against production by the repo's tooling; the
checklist at the bottom is for you to run once and tick.

## Nightly logical backup

`infra/backup/pg-backup.sh` runs `pg_dump -Fc` (custom format, already compressed) inside the postgres
container, writes `homeledger-<UTC timestamp>.dump` into `BACKUP_DIR` (default `/var/backups/homeledger`,
mode 700/600), uploads it with the AWS CLI, prunes local dumps older than `BACKUP_KEEP_DAYS` (14), and
exits non-zero on any failure (optionally pinging `HEALTHCHECK_PING_URL/fail`). Setup (IAM user,
bucket lifecycle, systemd timer) is in `docs/deploy-lightsail.md` section 12.

- Retention: local days via `BACKUP_KEEP_DAYS`; S3 via a **bucket lifecycle rule** (for example expire
  after 30-90 days, optionally transition to a colder class). The script holds only `PutObject`, so a
  compromised host cannot delete your history.
- Uploaded files (`uploads` volume) are not backed up: they are temporary inputs, deleted after the
  retention window, and every import can be re-run from the original export.
- Test without S3: `BACKUP_SKIP_UPLOAD=1 infra/backup/pg-backup.sh`.

## Lightsail snapshots

Instance -> Snapshots -> enable **automatic snapshots** (choose a time outside 03:15 so the two do not
overlap) and take a manual snapshot before risky changes. Snapshots are crash-consistent disk copies:
good for "the instance is gone", not a substitute for the logical dump. Restoring a snapshot creates a
new instance; re-attach the static IP, then confirm DNS and the firewall rules.

## Restore

`infra/backup/pg-restore.sh <dump>` restores into a **scratch database** (`<db>_restore_test`) and
prints exact row counts per table (`pg-restore.sh --counts [db]` prints them for any database); it never touches the live database. Only
`pg-restore.sh <dump> --into-live` replaces the live DB: it needs an interactive terminal and makes you
type the database name. Stop writers first: `docker compose -f docker-compose.prod.yml stop api worker`,
and start them again afterwards.

Fetch a dump from S3: `aws s3 cp s3://CHANGE_ME_BUCKET/homeledger/<file>.dump .`

## Restore test (run once, tick each box)

Do this on the production host after the first real data exists, and again after major schema changes.

- [ ] `./backup/pg-backup.sh` completes, prints `uploaded to s3://...`, and the object is in the bucket.
- [ ] Download that object to a different directory: `aws s3 cp s3://.../<file>.dump /tmp/restore-test.dump`.
- [ ] `./backup/pg-restore.sh /tmp/restore-test.dump` (scratch mode) ends with `restore into '..._restore_test' finished`.
- [ ] Compare row counts: the script prints them for the scratch DB; run `./backup/pg-restore.sh --counts`
      for the live DB (counts for `Transaction`, `Account`, `User`, ... must match, apart from rows
      written since the dump).
- [ ] Drop the scratch DB (the command is printed by the script) and `rm /tmp/restore-test.dump`.
- [ ] Note the date of this test in your own records (and the time the restore took).
- [ ] Optional full rehearsal: restore a Lightsail snapshot to a **new** instance and confirm it boots.
