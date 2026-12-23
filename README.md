# Paul Remembers

A private journal for family and friends. Write entries with photos, videos and voice notes, keep several journals, and share them with the people you choose. It runs in the browser on Windows, Mac, iPhone, iPad and Android, and can be installed like a normal app.

**Open it at https://paulremembers.poquitoware.com**

Paul Remembers is invite-only. You can create an account only with an email address that has been invited.

## What it does

### Writing entries
- Entries have a title, text, date and time, photos and videos, voice recordings, a place and a mood.
- Paste a photo you copied (Ctrl+V), or add photos and videos from your device. iPhone photos (HEIC) are converted so every device can show them, and big videos are made smaller so they can be saved online.
- Voice recordings can be turned into text (a transcript). This runs on your own device; the recording isn't sent anywhere to be transcribed.
- For the place, the arrow button fills in your area and lists nearby shops, restaurants and other places to select from.
- Links in an entry show as a short link with the site's name.
- **Save** lights up once you've changed something, and the app asks before you leave without saving.
- Open a photo or video full screen to download it (on iPhone, **Save** opens the Share sheet).

### Finding things
- The **Journal** page lists entries by month, with search and filters (bookmarks, photos and videos, places).
- The **Calendar** shows the days you wrote on, with a photo from each day.
- **Insights** shows your writing streaks, words written, top places and "On this day" memories from past years.

### Journals and sharing
- Keep several journals, such as Travel or Family. Select the journal's name at the top of the page to switch between them.
- Share one entry with a private link, or share a whole journal with someone by email. Each person **Can read** or **Can edit**.
- The app emails the invite for you. You can see who has opened the journal, send the invite again, or stop sharing.
- In shared journals, each entry shows the icons of the people who wrote or changed it. Pick your own name and icon in **Account**.
- If two people change the same entry at once, the app warns you and lets you keep yours, use theirs, or keep both.

### Comments and reactions (shared journals only)
- Comment on an entry in a chat-style conversation. You can edit or delete your own comments, and the journal's owner can delete any comment.
- React to an entry with an emoji. Rest the mouse on an emoji (or press and hold it on a phone) to see who chose it.
- Comment and reaction counts show on the journal cards.

### Your own backups
- **Settings → Backup → Download backup** saves everything in your journals to one .zip file. **Restore from backup** brings back the journals you select.
- **Back up every day** can save a backup by itself at a time you pick. In Edge or Chrome on a computer it saves to a folder you choose and keeps the newest 7.
- On iPhone and iPad, backups bigger than 400 MB can't be saved, so make those on a PC or Mac.
- Deleted journals and entries go to **Settings → Recently deleted** for a while first, so you can bring them back.
- The app doesn't back up your data for you. Please make your own backups.

### Making it yours
- **Appearance**: Light, Dark, or Automatic (matches your phone or computer).
- **Text size**: Automatic, Normal, Large, Larger or Largest.
- **Lock**: a passcode the app asks for each time it opens on that device.
- **Help** has questions and answers and a one-minute guided tour.

### Bringing in entries from Apple Journal
Import the export that the Journal app on iPhone makes. Titles, text, dates, photos, live photos, videos, map pins and places come across. Importing the same export again only adds the entries you don't have yet. See [Importing from Apple Journal](#importing-from-apple-journal) below.

## How your journal is stored

- **On your device.** Each device keeps its own copy, so the app opens quickly and works without an internet connection.
- **In your online account.** When you're online, your changes are saved to your account and show up on your other devices. This is how sharing, comments and reactions work. The online part uses [Supabase](https://supabase.com).
- **Updates never wipe your data.** A full download of your journals happens only the first time you sign in on a device, after you erase the app's data, or if your device clears the browser's storage.
- On iPhone, Safari and the app added to your Home Screen keep separate copies, so use the same one each time.

## Getting started

1. Open the link in your invite email and create your account with the same email address the invite was sent to.
2. Install the app so it opens like any other app:
   - **Windows or Mac (Edge or Chrome):** select the install button at the right end of the address bar.
   - **iPhone or iPad (Safari):** tap the Share button, then **Add to Home Screen**.
   - **Android (Chrome):** tap ⋮, then **Add to Home screen** or **Install app**.
3. Take the guided tour in **Help**, then select **＋ New entry** to write your first one.

## Importing from Apple Journal

1. On iPhone: open Journal, tap ⋯ → **Settings** → **Export Journal**, and save it to iCloud Drive.
2. In the Files app, press and hold the `AppleJournalEntries` folder and tap **Compress**.
3. On your computer, download the .zip from icloud.com (or iCloud Drive in File Explorer).
4. In Paul Remembers, go to **Settings → Import** and drop the .zip in.

### iPhone videos on Windows

iPhone videos use a format called HEVC. Edge and Chrome on Windows play them once you install the free **HEVC Video Extensions** from the Microsoft Store. Without it, the app shows a download link for the video instead.

---

## For whoever looks after the app

### How it's built
- React + TypeScript, built with Vite, as an installable web app (PWA) with a service worker (`public/sw.js`).
- Each device stores journals in the browser with Dexie (IndexedDB). See `src/db.ts`.
- Sign-in, sync, sharing, comments, reactions and the Admin page use Supabase. The code is in `src/cloud/`. The database tables and security rules are all in `supabase/setup.sql`. Invite emails are sent by `supabase/functions/send-invite`.
- The Apple Journal importer is in `src/importer/`.

### Running it on your computer

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # sync, backup, zip and database version tests
npm run build    # production build in dist/
```

To try it without the online account, run it with the Supabase values empty: `VITE_SUPABASE_URL= VITE_SUPABASE_KEY= npm run dev`. It then keeps everything on that one browser.

### Publishing
- Every pull request runs the tests on GitHub (`.github/workflows/tests.yml`).
- Every merge to `main` runs the tests again, then builds and publishes the site with GitHub Pages (`.github/workflows/deploy.yml`). If a test fails, nothing is published.
- The site is served at paulremembers.poquitoware.com. The repository must stay public, because GitHub's free plan can't publish Pages from a private repository.
- Merge pull requests with GitHub's normal **Merge pull request** button (not squash or rebase). The version number in **About** counts those merges.

### Changing the database
- After a pull request that changes `supabase/setup.sql` is merged, run the whole file in the Supabase SQL Editor. It's safe to run again.
- Every change to `setup.sql` raises its database version (at the end of the file) and `SETUP_VERSION` in `src/cloud/admin.ts`. The tests refuse a change that forgets. **Admin** shows whether the online database is up to date.

### More guides
- [docs/SETUP-SIGN-IN.md](docs/SETUP-SIGN-IN.md): setting up sign-in, sync and sharing from scratch.
- [docs/BACKUPS.md](docs/BACKUPS.md): Recently deleted, the nightly backup and how to restore from it.
- [docs/versions/](docs/versions/): what changed in each major version.
- [DECISIONS.md](DECISIONS.md): the decisions behind the app, and how we work.

### Keep private things out
This repository is public. Never commit journal exports, backups, passwords or keys. `.gitignore` already leaves out `.zip` files and `AppleJournalEntries/`.
