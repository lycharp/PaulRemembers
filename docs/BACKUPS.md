# Backups

Paul Remembers has three layers of protection for what's stored online:

| Layer | What it covers | How long | Who brings it back |
|---|---|---|---|
| **Recently deleted** (in the app) | Journals and entries someone deletes, with their photos, videos and recordings | 7, 15 or 30 days (Admin → Keep deleted things for) | The person, in Settings → Recently deleted |
| **Nightly backup** to Backblaze B2 | The whole online database and every photo, video and recording, encrypted | Each night's copy for 7, 15 or 30 nights (the same setting). Old versions of changed or removed files for 30 days (set in Backblaze, not by the app) | Run "Restore from nightly backup" (below) |
| **Supabase daily backups** (Pro plan) | The database only, not files | 7 days | Supabase dashboard (whole database at once) |

People's own downloaded backups (Settings → Backup) still work as before.

**One setting for every wait.** Admin → **Keep deleted things for** (7, 15 or 30 days) decides how long Recently deleted keeps things, how long an inactive person's journals wait before they're deleted for good, and how many nights of database copies are kept. It counts from when each thing was deleted, so a change applies to everything already waiting: shorten it and anything older goes that night. The only wait it doesn't change is Backblaze's 30-day rule for earlier copies of files (step 3 below); change that in Backblaze if you ever want to.

**What happened, and did it work?** Admin → **Activity** lists every restore, "Delete now", the nightly clean-up, restores from a backup, inactivating and reactivating people, other admin changes, and anything that failed in the app, with who, when and the result. Each line is kept for a year. The nightly job's own log is in GitHub → **Actions** → **Nightly backup** (kept by GitHub for 90 days; counts only, never what anyone wrote).

## One-time setup (about 30 minutes)

You'll make 8 GitHub secrets. Keep this page open and work down it.
GitHub secrets live at: **github.com/lycharp/PaulRemembers → Settings → Secrets and variables → Actions → New repository secret**. For each one, type the **Name** exactly as shown, paste the value into **Secret**, then select **Add secret**.

### 1. Run the database update

Supabase → **SQL Editor** → **New query** → paste all of `supabase/setup.sql` → **Run**. This adds Recently deleted. It's safe to run again.

### 2. Backblaze account and bucket

1. Go to **backblaze.com** → **B2 Cloud Storage** → sign up. It asks for a card; the first 10 GB are free and after that it's about $7 per TB a month.
2. Left menu → **Buckets** → **Create a Bucket**.
   - **Bucket Unique Name**: something like `paulremembers-backup-` plus a few random letters (names are shared by everyone on Backblaze).
   - **Files in Bucket are**: **Private**.
   - Default encryption and Object Lock: leave **Disable** (the backup job locks every file itself).
   - Select **Create a Bucket**.
3. On the new bucket, open **Lifecycle Settings** (or **Add Rule**), choose **Keep prior versions for this number of days**, type **30**, and save.
4. Make secret **`B2_BUCKET`** = the bucket name.
5. Left menu → **Application Keys** → **Add a New Application Key**.
   - Name: `paulremembers-backup`. **Allow access to Bucket(s)**: the new bucket. **Type of Access**: **Read and Write**. Select **Create New Key**.
   - It shows the key **once**. Make secret **`B2_KEY_ID`** = keyID and **`B2_APP_KEY`** = applicationKey.

### 3. Supabase file access keys

1. Supabase → **Storage** → **S3** settings (or Project Settings → Storage).
2. Make secret **`SUPABASE_S3_REGION`** = the **Region** shown there (for example `us-east-1`).
3. Under **S3 Access Keys** select **New access key**, describe it as `nightly backup`, and create it. It shows the secret **once**.
4. Make secret **`SUPABASE_S3_KEY_ID`** = Access key ID and **`SUPABASE_S3_SECRET`** = Secret access key.

### 4. Supabase database address

1. Supabase → **Connect** (top of the project page) → **Session pooler** → copy the URI. It looks like `postgresql://postgres.bnwoviixtfvqumvhoftt:[YOUR-PASSWORD]@aws-0-….pooler.supabase.com:5432/postgres`.
   (Use Session pooler, not Direct: GitHub can't reach the direct address.)
2. Replace `[YOUR-PASSWORD]` (including the brackets) with your database password. Don't know it? Project Settings → Database → **Reset database password**. The app doesn't use this password, so resetting it doesn't affect anyone.
3. Make secret **`SUPABASE_DB_URL`** = the whole URI with the password in it.

### 5. The backup password

1. Make a long password (20+ characters). A password manager's "generate" button is ideal.
2. **Save it in your password manager first.** Without it, nobody (including us) can ever open the backups.
3. Make secret **`BACKUP_PASSWORD`** = that password.

### 6. First run

GitHub → **Actions** → **Nightly backup** → **Run workflow** → **Run workflow**. The first run copies every file, so it may take a while. A green tick means it worked; a red cross means something needs fixing (send the link to Claude).

After that it runs by itself every night at about 2:30 AM Chicago time. GitHub emails you if a run fails.

## Bringing something back

**Someone deleted something recently (within Keep deleted things for):** Settings → **Recently deleted** → **Restore**. It comes back on every device at their next sync. A restored journal comes back whole: its entries, photos, sharing (the same people, Can read or Can edit), private entry links, comments and reactions.

**Older than that, deleted by a mistake or a bug, or an entry that was changed and you want the earlier words:**

1. GitHub → **Actions** → **Restore from nightly backup** → **Run workflow**.
2. **Which night**: the date of a backup from before the problem (the run log lists the nights it has). Leave it empty for the latest.
3. Select **Also offer the earlier version of entries that were changed since that night** only if you want earlier versions of entries that still exist.
4. **Run workflow**. When it finishes, open the app → Settings → **Recently deleted**. Everything it found is listed as "From the backup of …". Journals come back whole, with their sharing, comments and reactions. Restore what you want; the rest disappears by itself after the Keep deleted things for days.

Nothing in anyone's journal changes until someone presses Restore.

**Everything is gone (Supabase lost the project):** each night's copy has the full database in Supabase's own format (`roles.sql`, `schema.sql`, `data.sql`) plus every file. Bringing a whole new project back is a careful, manual job; ask Claude to walk you through it using [Supabase's restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).

## People who leave

Never delete a person in the Supabase dashboard: it would erase everything they ever wrote, in every journal (the database now refuses it). Use Admin → People → **Inactivate** instead:

- They're signed out, can't sign in, and come off every shared journal they were in.
- Their own journals that nobody else wrote or commented in go to Recently deleted and are deleted for good after the Keep deleted things for days.
- Their journals that others wrote in are kept and listed on Admin under **Kept journals**, where you can **Give to…** someone else (they become the owner) or **Delete** one.
- Everything they wrote, commented or reacted in other people's journals stays, greyed out, with "(inactive)" by their name.
- **Reactivate** lets them sign in again, puts them back on their shared journals (those that still exist) and brings back their journals if the wait isn't over.

## What's in the bucket

- `db/<date>/` — that night's database, 4 files, each ending in `.bin` (encrypted).
- `files/<entry>/<photo>.bin` — every photo, video and recording (encrypted). File names are only ids, never titles.

## Honest limits

- A backup is at most one day old. Something written and lost on the same day isn't in it.
- If `BACKUP_PASSWORD` is lost, the backups can't be opened.
- If more than 1,000 files would disappear in one night, the backup stops and fails instead of following along (protection against a mass wipe). If that was on purpose, ask Claude to run it once with a higher limit.
- GitHub pauses scheduled jobs in a public repo after 60 days with no changes to the repo. GitHub emails you first; select **Enable workflow** on the Actions page to turn it back on.
- Single photos removed from an entry that still exists aren't listed in Recently deleted (the entry is still there). The nightly backup still has them.
