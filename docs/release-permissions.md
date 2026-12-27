# Release checklist: CRUD permissions, login safety, due dates, Inbox and issue settings

For whoever releases the `main` branch to production. It includes the permissions, login safety, due dates, Inbox, settings pages, draft projects, search and issue title work, plus bulk edits, export, the Trash, saved filters, subtasks, "blocked by" and the Dashboard: commit `bb3e0f9` or later. The build must also include the Next.js 16.5.3 upgrade, which closes critical security holes; `package.json` shows the version.

The new version ignores the old permission keys, so the database has to be prepared **before** the new app starts. The preparation only adds data, and the current app keeps working while you do it. People are only interrupted during step 6.

Every command for the database, uploads, images and rollback was rehearsed on a throwaway copy with Podman, except pushing and pulling images and the `docker compose` commands. The edited `docker-compose.yml` was only checked with `podman-compose config`. The last rehearsal, on 2026-12-27, used `bb3e0f9`.

## Two things that can go badly wrong

1. **Starting the new version before the backfill (step 5) locks everyone out, Admins included.**
2. **Replacing the app container deletes every uploaded attachment**, because `docker-compose.yml` keeps `/app/uploads` inside the container. Do not run `docker compose up`, `down` or `pull` followed by `up` until step 6 has copied the files into a volume.

## Before release day

- [ ] The branch is reviewed and `npm test` passes on it.
- [ ] The team knows that draft projects become private: only the creator, the lead, the project's members and roles that see everything can still open one. Publishing it, or adding people to it, opens it up again.
- [ ] A clean checkout of the branch is used for building. A working folder can hold files that shouldn't end up in an image, such as `backfill-plan.json`, which lists staff names.
- [ ] Two images are built and available on the server: the app, and a "tools" image that also has the Prisma command line. Use a new tag; don't overwrite `v1`.

```bash
export NEW=172.18.18.66:4040/mithun/taskcraft:v2-permissions
docker build -t "$NEW" .
docker build --target builder -t "$NEW-tools" .
docker push "$NEW" && docker push "$NEW-tools"
```

- [ ] Neither image contains the seed file, which holds staff details and the starting password. Both commands must print nothing:

```bash
docker run --rm "$NEW" find /app -name seed.js -not -path "*/node_modules/*"
docker run --rm "$NEW-tools" find /app -name seed.js -not -path "*/node_modules/*"
```

- [ ] A time is agreed with the team. Allow for a short interruption in step 6.
- [ ] The team knows that anyone still using the starting password must choose a new one at their next sign-in, and that five wrong passwords lock an account for 15 minutes.
- [ ] The team knows that the Inbox now lists what others did instead of their assigned issues, which are under My Issues. It starts empty.
- [ ] The team knows that everyone gets one reminder a day in their Inbox, and on Telegram if they linked it, from 9:00, listing their issues that are overdue, or due today or tomorrow. Nobody gets one until due dates are set.
- [ ] The team knows that deleted issues now go to the Trash, where they can be restored for 30 days.
- [ ] The team knows about the other new features: changing several issues at once, exporting a list, saved filters, subtasks, "blocked by" and the Dashboard. The user manual covers them.
- [ ] Someone who knows the projects is available to review the plan in step 5.

## 1. Prepare the server

Run everything in one terminal, in the folder with `docker-compose.yml` and `.env`. Stop if a command fails or an "Expect" line doesn't match.

```bash
export NEW=172.18.18.66:4040/mithun/taskcraft:v2-permissions
export APP=taskcraft DB=task_craft_postgres NET=finx-network
export WORK="$HOME/taskcraft-release"
mkdir -m 700 -p "$WORK"

docker pull "$NEW" && docker pull "$NEW-tools"
docker ps --format '{{.Names}}  {{.Image}}'

# Keep the exact image that is running now, whatever happens to its tag.
docker tag "$(docker inspect "$APP" --format '{{.Image}}')" taskcraft:rollback
cp docker-compose.yml "$WORK/docker-compose.before.yml"

# The tools use the same database as the running app.
export DATABASE_URL="$(docker exec "$APP" printenv DATABASE_URL)"
tools() { docker run --rm --network "$NET" -e DATABASE_URL -v "$WORK:/work" "$NEW-tools" "$@"; }
```

**Expect:** `docker ps` lists the app and database under the names set above. If they differ, change `APP`, `DB` and `NET` first.

On a server with SELinux enforcing, use `-v "$WORK:/work:Z"` in `tools`, and `:ro,Z` for the copy in step 6. Prisma may print an "Update available" box; ignore it and don't upgrade.

`$WORK` will hold staff data. Keep it off shared folders, and delete it when the release is settled.

## 2. Freeze role changes

- [ ] Ask Admins not to change roles, or anyone's role, until step 8. The current version drops the new permissions when it saves a role.

## 3. Back up

```bash
docker exec "$DB" sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$WORK/before.dump"
docker exec -i "$DB" pg_restore --list < "$WORK/before.dump" | grep -c "TABLE DATA"

docker exec "$APP" sh -c 'ls -d /app/uploads && find /app/uploads -type f | wc -l; echo "UPLOAD_DIR=$UPLOAD_DIR"'
docker cp "$APP:/app/uploads" "$WORK/uploads"
find "$WORK/uploads" -type f | wc -l
```

**Expect:** about 20 tables in the dump, and the same number of files in both counts. `UPLOAD_DIR` should be empty; if it is set, use that folder instead of `/app/uploads` everywhere below. If `/app/uploads` doesn't exist, nothing was ever uploaded: run `mkdir "$WORK/uploads"` and continue.

- [ ] Copy `before.dump` and `uploads` to another machine.

## 4. Add the new columns and tables

Preview first:

```bash
tools npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script
```

**Expect** only these:

- on `Project`: `ADD COLUMN "creatorId" TEXT` and its foreign key
- on `User`: `ADD COLUMN` for `failedLogins`, `lockedUntil`, `mustChangePassword` and `dueRemindedOn`
- on `Issue`: `ADD COLUMN` for `dueDate` and `parentId`, an index for each, and a foreign key for `parentId`
- `CREATE TABLE "AuditEvent"` and its two indexes
- `CREATE TABLE "Notification"` and `"NotificationMute"`, with one index and six foreign keys
- `CREATE TABLE` for `"IssueLabel"`, `"IssueTemplate"` and `"ResponseLimit"`, and two unique indexes
- `CREATE TABLE "TrashedIssue"`, with two indexes and one foreign key
- `CREATE TABLE "IssueBlock"`, with one index and two foreign keys
- `CREATE TABLE "SavedFilter"`, with one unique index and one foreign key

**Stop if there is any `DROP` or any other table**: production then differs from what this release was tested with.

```bash
tools npx prisma db push --skip-generate
```

**Expect:** "Your database is now in sync". Never add `--accept-data-loss`; if Prisma asks for it, stop.

## 5. Backfill permissions

Make a plan. This changes nothing:

```bash
tools node scripts/backfill-permissions.js --out /work/plan-1.json
sudo chown "$(id -u)" "$WORK/plan-1.json"
```

Review the report, and edit `$WORK/plan-1.json` where needed:

- [ ] **Roles gaining CRUD grants:** Admin and Member are listed, and any custom roles look right.
- [ ] **Projects without a creator:** each `creatorId` is the person who should own the project. The creator can edit and delete it; a lead who isn't the creator can only edit it. Entries marked "from current lead" are guesses, so check those. IDs are listed under `people`.
- [ ] **Project members outside the project's team:** anyone marked "LOSES ACCESS" needs `"addToTeam": true` to keep it. That also lets them see the team's other projects.
- [ ] **Team members who will newly see a project:** nobody is listed who shouldn't see it.

Apply the reviewed plan:

```bash
tools node scripts/backfill-permissions.js --apply /work/plan-1.json
```

**Expect:** everything under "Applied", nothing under "Skipped".

## 6. Switch to the new version

People can't use TaskCraft from here until the new app is up.

```bash
docker stop "$APP" taskcraft_telegram_bot

# Catch anything created since steps 3 and 5.
docker exec "$DB" sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$WORK/at-switch.dump"
tools node scripts/backfill-permissions.js --out /work/plan-2.json
tools node scripts/backfill-permissions.js --apply /work/plan-2.json

# Move the uploads into a volume that outlives the container.
docker volume create taskcraft_uploads
rm -rf "$WORK/uploads-final" && docker cp "$APP:/app/uploads" "$WORK/uploads-final"
docker run --rm -v "$WORK/uploads-final:/from:ro" -v taskcraft_uploads:/to "$NEW-tools" sh -c 'cp -a /from/. /to/ && find /to -type f | wc -l'
```

**Expect:** the last number is the same as in step 3, or higher if files were added since. Do not continue if it is lower. If there was no uploads folder in step 3, skip the two copy commands.

Read plan 2's report before applying it. Usually it only lists projects created since step 5, plus the outsiders you chose to leave out.

Edit `docker-compose.yml`: set `image:` of **both** services to the new tag, and give the `taskcraft` service the volume:

```yaml
services:
  taskcraft:
    image: 172.18.18.66:4040/mithun/taskcraft:v2-permissions
    volumes:
      - taskcraft_uploads:/app/uploads
  taskcraft_telegram_bot:
    image: 172.18.18.66:4040/mithun/taskcraft:v2-permissions

volumes:
  taskcraft_uploads:
    external: true
```

Then check the file and start:

```bash
docker compose config | grep -E "image:|taskcraft_uploads"
docker compose up -d
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:4141/login
docker logs --tail 20 "$APP"
```

**Expect:** both services show the new image, the page returns `200`, and the log has no errors.

## 7. Check access

```bash
docker exec "$APP" sh -c 'find /app/uploads -type f | wc -l'
tools node scripts/backfill-permissions.js --out /work/plan-3.json
```

**Expect:** the same file count as step 6, and `0` for roles, users without a role, and projects without a creator.

In the browser:

- [ ] **Admin:** sees every team and project, and Settings → Roles shows Admin as "Can do everything, everywhere". Audit log → Activity lists their own sign-in.
- [ ] **Member:** sees their own teams' projects and no others, can create an issue and comment, and has no Members, Audit Log or Roles link.
- [ ] **Project lead who isn't the creator:** can edit the project, but has no "Danger zone" in its settings.
- [ ] **Project creator:** has the "Danger zone". Don't delete anything to test it.
- [ ] Assigning someone an issue shows up in their Inbox, with a number in the sidebar.
- [ ] **Admin:** can add a label under Settings → Issues → Labels. If not, step 5 was skipped or ran with an older tools image.
- [ ] An issue can be given a due date, and its card shows the date.
- [ ] A subtask can be added to an issue, and an issue can be marked as blocked by another.
- [ ] A test issue can be deleted, shows up in the Trash, and can be restored.
- [ ] A filter can be saved and opened again.
- [ ] **Member:** the Dashboard opens and only counts issues from projects they can see.
- [ ] An attachment uploaded before the release opens, and a new one can be uploaded.
- [ ] Someone added to a team in step 5 can open their project.

## 8. Finish

- [ ] Decide whether to sign everyone out. People who are already signed in stay so for up to 30 days, and are only asked to replace the starting password at their next sign-in. To make that happen now: `docker exec "$DB" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM \"Session\""'`
- [ ] Commit the `docker-compose.yml` change, so the next deploy keeps the volume.
- [ ] Tell Admins they can change roles again, now in Settings → Roles.
- [ ] After a week without problems, delete `$WORK` and the `taskcraft:rollback` image. Keep one backup according to your own policy.

## Rolling back

The old version still works on the updated database, so going back doesn't need a restore. In `docker-compose.yml`, set both images to `taskcraft:rollback`, **keep the volume lines**, and run:

```bash
docker compose up -d
```

Know before you do:

- Each role gets its old access back. Changes made in the new role editor don't carry over.
- The old version ignores account locks and forced password changes, and records nothing in the audit log.
- Roles created in the new editor have no special permissions in the old version.
- The old version has the security holes this branch fixes, so treat it as temporary.
- The old version doesn't show subtasks, "blocked by", due dates or saved filters, but keeps them. Issues deleted in it skip the Trash and can't be restored.
- Before moving forward again, move the old plans aside with `mkdir -p "$WORK/old-plans" && mv "$WORK"/plan-*.json "$WORK/old-plans/"`. The backfill won't overwrite a plan, so the next command would apply the old one. Then repeat steps 2, 5 and 6. If the old version saved a role in the meantime, its new permissions are gone until the backfill adds them again, and custom changes have to be redone by hand.

Restore the database only if its data is actually damaged. **This permanently loses everything done since the backup:**

```bash
docker stop "$APP" taskcraft_telegram_bot
docker exec -i "$DB" sh -c 'pg_restore --clean --if-exists --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$WORK/at-switch.dump"
```
