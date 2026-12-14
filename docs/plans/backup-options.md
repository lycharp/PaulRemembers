> Plan document from 2026-12-11 (online copy: https://claude.ai/artifact/5JXctt1aRFW9JTu3FLovKi). Paul chose A and B together; built in [#90](https://github.com/lycharp/PaulRemembers/pull/90). How it works now: [docs/BACKUPS.md](../BACKUPS.md).

# Backup options for Paul Remembers

Dec 11, 2026 · Paul

## Where things stand

My recommendation: a nightly copy of the database and every photo, video and recording to Backblaze B2, a separate company that keeps old versions for 30 days, plus a 30-day "undo" for deletes inside the app. Expected cost is under $1 a month on top of Supabase Pro.

Today only half of the app is protected by a provider:

- **Words (entries, journals, comments, reactions):** Supabase Pro keeps a daily backup for 7 days. A restore puts back the whole database, not one entry.
- **Photos, videos and voice recordings:** not backed up by anyone. Supabase says plainly that its backups "do not include objects you store via the Storage API" ([Supabase backups](https://supabase.com/docs/guides/platform/backups)). If a file is deleted or Supabase loses it, it is gone.
- **Phone and computer backups:** each person makes their own. They help, but on iPhone they are large (about 650 MB for your week of backups) and unreliable, so they are not a safety net we can count on.

## The options side by side

Costs assume the whole app holds 10 to 50 GB of photos and videos for about 10 people. Your Supabase Usage page shows the real number.

| Option | Covers words | Covers photos and videos | Extra cost a month | Work to set up | Getting one entry back |
| --- | --- | --- | --- | --- | --- |
| A. Nightly copy to Backblaze B2, old versions kept 30 days (recommended) | Yes, every night | Yes, every night | Under $1 | 1 PR, plus about 30 minutes of your clicks | I run a "restore" job for that night; the entry comes back with its photos |
| B. 30-day undo for deletes inside the app (recommended with A) | Yes, deleted items only | Yes, deleted items only | $0 | 1 PR (could share A's PR) | Select it in a "Recently deleted" list and press Restore |
| C. Supabase Point-in-Time Recovery | Yes, to any minute | No | About $100 (7 days) to $400 (28 days) | A switch in Supabase | Whole database rolled back, or copied to a new project and the entry moved over by hand |
| D. Move photos and videos to a provider with built-in versions | No (still needs A or C) | Yes, automatically | Under $1 | 3 or more PRs, and every existing file moved | Old version taken from the provider |
| E. Keep phone and computer backups only (today) | Yes, if the person made one | Yes, if the person made one | $0 | None | Restore picker on that device |

Prices: [Supabase PITR](https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery), [Supabase pricing](https://supabase.com/pricing), [Backblaze B2 pricing](https://www.backblaze.com/cloud-storage/pricing) ($6.95 per TB a month, first 10 GB free), [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing).

## Each option in plain words

### A. Nightly copy to Backblaze B2

Every night a small job on GitHub (the same place the app is built) copies the whole database and any new or changed photos, videos and recordings into a private Backblaze B2 bucket. B2 keeps the old copy whenever a file is changed or deleted, and a rule removes those old copies after 30 days ([B2 lifecycle rules](https://www.backblaze.com/docs/en/cloud-storage-lifecycle-rules)). Backblaze is a different company in a different data centre from Supabase, so one outage or mistake cannot take out both.

- **Cost:** first 10 GB free, then about $0.007 per GB a month. Copying out of Supabase uses a little of the 250 GB a month Pro allows, because only new files are copied after the first night.
- **Your part:** make a Backblaze account (needs a card), create one bucket, and paste three keys into GitHub. I will give exact clicks.
- **Restore one entry or journal:** you tell me which one and roughly when. I run a "restore" job that picks that night's copy and puts the entry and its files back, without touching anything else.
- **Privacy:** everything is locked with a secret key before it leaves GitHub, so Backblaze only holds scrambled files. You keep a copy of the key in a safe place. Things a person "deletes for good" stay in the backup for up to 30 days; the privacy page should say so.
- **Honest weaknesses:**
  - I cannot reach Supabase from my workspace, so the first real run is the first real test. A backup that has never been restored is not proven, so the plan includes a test restore into a spare place before we call it done.
  - If the secret key is lost, the backups cannot be opened by anyone, including us.
  - GitHub can pause nightly jobs on a repo with no changes for 60 days. GitHub emails you when a run fails, and I would add a monthly check, but someone has to read those emails.
  - It is one night old at worst. Anything written today and lost today is not in it.

### B. 30-day undo for deletes

Today a delete removes the entry, journal or file from Supabase straight away. With this change, a delete only hides it. A "Recently deleted" list lets the owner restore it, and anything older than 30 days is removed for good automatically.

- **Cost:** $0. Storage grows a little because deleted items wait 30 days.
- **Restore:** the person does it themselves, no help needed. This covers the most common real accident, someone deleting the wrong thing.
- **Privacy:** "Delete for good" would really mean "gone in 30 days". We can keep a separate "erase now" for people who need it.
- **Honest weaknesses:** it does nothing if Supabase itself fails, if a bug changes an entry instead of deleting it, or if an account is lost. It also touches every place the app deletes things, so it needs careful testing.

### C. Supabase Point-in-Time Recovery

Supabase records every change, so the database can be rolled back to any minute in the last 7, 14 or 28 days.

- **Cost:** about $100, $200 or $400 a month. It replaces the free daily backups.
- **Restore:** rolling back the live app undoes everyone's work since then. The safer way is a copy to a new Supabase project and moving the one entry over by hand.
- **Honest weaknesses:** still no photos, videos or recordings, and still at the same company. For about 10 people this is a lot of money for half a backup. I would not pick it.

### D. Move files to a provider with built-in versions

Photos and videos would live in Backblaze B2 or Cloudflare R2 instead of Supabase Storage, with old versions kept automatically.

- **Cost:** under $1 a month, and less Supabase storage used.
- **Honest weaknesses:** a big rebuild of how the app uploads, shares and shows every photo, including who is allowed to see what in shared journals. Every existing file has to be moved. The database still needs A or C, and the files still sit with only one company. Cloudflare R2 can lock files against deletion but its docs do not offer old versions the way B2 does ([R2 bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/)). Much more risk than A for the same protection.

### E. Phone and computer backups only

What we have today. It stays useful as a personal extra, but it depends on each person remembering, and on iPhone it often fails. It should not be the main safety net.

## Recommendation: A and B in one PR

A protects against the big disasters (Supabase losing data, a bad bug, a lost account). B protects against the everyday one (someone deletes the wrong thing) and lets people fix it themselves. Together they cost under $1 a month and keep Supabase's free 7-day database backups as a third layer. I checked the app's code: today a delete wipes the entry's words and removes its photo file at once, and an edit overwrites the old text with no history, so both gaps are real.

If you OK this, the steps would be:

1. I write the plan into DECISIONS.md and build A and B in one PR, including a "restore one entry" job.
2. You make the Backblaze account and paste the keys into GitHub, following my step-by-step list. You save the secret key somewhere safe (a password manager is best).
3. The first nightly copy runs. I run a test restore of one of your entries into a spare place and show you it came back with its photos.
4. You try "Recently deleted" on your iPhone and computer.

After this, the iPhone daily backup could become optional instead of something that nags every day. That is a separate decision for later.

Open question: how much do photos and videos take up today? Your Supabase Usage page shows it under Storage. It only changes the cost estimate, not the plan.
