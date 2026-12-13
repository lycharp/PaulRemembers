# Decisions

This file records Paul's decisions for Paul Remembers: how we work, what the app does and why, and the ideas we said no to.

**Keep it up to date.** Every pull request that makes or changes a decision adds a row here, with the date and the PR link. If a decision is reversed, keep the old row and add a new one that says so.

PR links go to https://github.com/lycharp/PaulRemembers/pull/NUMBER.

## Standing rules (how we work)

| Rule | Since | Where it came from |
|---|---|---|
| Agree a short, plain plan with Paul before any code is written. Investigation is fine without asking. | 2026-11-09 | [#25](https://github.com/lycharp/PaulRemembers/pull/25) |
| Say "select", never "tick", in the app, Help, PR descriptions and messages. | 2026-11-10 | [#29](https://github.com/lycharp/PaulRemembers/pull/29) |
| Never say the app backs up your data for you. People make their own backups. (The nightly backup from 2026-12-13 is Paul's safety net for the online copy; the app still doesn't promise it.) | 2026-11 | Project chat |
| Combine related changes into fewer pull requests. | 2026-11-16 | Project chat |
| Merge with GitHub's normal "Merge pull request" button (not squash or rebase), because the version number counts merge commits. | 2026-11-10 | [#31](https://github.com/lycharp/PaulRemembers/pull/31) |
| Version numbers: each merged PR adds .1. A big change starts a new number: 2.0 = #44, 3.0 = #56, 4.0 = #67, 5.0 = #79. About shows the version and its date. Before 2.0 the version was "1." plus the latest PR number. | 2026-11-16 | [#45](https://github.com/lycharp/PaulRemembers/pull/45) |
| Before each new major version, save main as a branch (`v2`, `v3`, `v4`) and keep it. | 2026-11-17 | [#56](https://github.com/lycharp/PaulRemembers/pull/56), [#67](https://github.com/lycharp/PaulRemembers/pull/67) |
| Paul's own journal export and entries are private and are never committed to the repo. | 2026-11-01 | [#1](https://github.com/lycharp/PaulRemembers/pull/1) |
| Paul runs `supabase/setup.sql` himself in the Supabase SQL Editor after any PR that changes it. | 2026-11-02 | [#3](https://github.com/lycharp/PaulRemembers/pull/3) |
| Every PR that makes or changes a decision adds a row to this file. | 2026-11-24 | This file |

## Product decisions

Newest first.

| Date | Decision | PR |
|---|---|---|
| 2026-12-13 | **Nightly backup with Backblaze B2.** Every night a GitHub job copies the whole online database and every photo, video and voice recording to a private Backblaze B2 bucket, encrypted with a password only Paul keeps. B2 keeps the old copy of anything changed or removed for 30 days, and database copies are kept for 30 nights. A second job, **Restore from nightly backup**, puts what a chosen night had (and is now deleted, or optionally changed) into Recently deleted. Chosen over Supabase Point-in-Time Recovery (about $100 to $400 a month, database only) and over moving files to another provider (big rebuild). Costs under $1 a month. The app's own text still tells people to make their own backups. Setup: docs/BACKUPS.md. | [#90](https://github.com/lycharp/PaulRemembers/pull/90) |
| 2026-12-13 | **Recently deleted (30 days).** When signed in, deleting a journal, entry, photo, video or recording hides it instead of wiping it. Settings → **Recently deleted** lists deleted journals and entries for 30 days with **Restore** (back on every device at the next sync) and **Delete now**. The journal's owner and its Can edit people can restore entries; only the owner can restore a journal. A restored journal is not shared again automatically. After 30 days the nightly job deletes them for good. Single photos removed from an entry that still exists aren't listed (the nightly backup covers them). The delete pop-ups say "You can bring it back from Settings → Recently deleted for 30 days" instead of "This cannot be undone" when signed in. | [#90](https://github.com/lycharp/PaulRemembers/pull/90) |
| 2026-12-08 | **Hummingbird app icon.** The app icon (iPhone home screen, Windows app, browser tab, splash and welcome page) is now the PoquitoWare hummingbird flying in front of a purple journal, on the orange PoquitoWare background (Paul picked design A of three). An iPhone keeps the old icon until Paul Remembers is deleted from the home screen and added again from Safari. | [#89](https://github.com/lycharp/PaulRemembers/pull/89) |
| 2026-12-08 | **Business names for Place.** "Use my location" still fills in the area straight away, then shows **Where are you?**: named places within about 100 m (300 m if almost nothing is that close), closest first, with what each is and how far, and the area at the bottom. Selecting one fills Place as "Business, City" (e.g. "Tim Hortons, Toronto"). Business names come from OpenStreetMap's free Overpass service (Google's list needs a billing account, so not used); small or new businesses can be missing, and a computer's location can be far off. | [#88](https://github.com/lycharp/PaulRemembers/pull/88) |
| 2026-12-06 | **More reactions (22).** Added 🙏 🥰 🎉 👏 🤗 🔥 😍 🤔 🧚 🍺 🍷 🏖️ 🌅 (sunset) 🌄 (sunrise) 💃 🎶 after the first six ❤️ 😂 😮 😢 👍 👎. The choices stay on one line: when they don't all fit (phones), the line scrolls sideways and round **‹ ›** arrow buttons show at each end that has more (swipe, or select an arrow). Paul chose arrows over a fade. | [#87](https://github.com/lycharp/PaulRemembers/pull/87) |
| 2026-12-06 | The **Open Account Settings** button in the "What's new" pop-up gets a thin outline so it clearly looks like a button (it looked like plain text). Done stays solid purple. | [#86](https://github.com/lycharp/PaulRemembers/pull/86) |
| 2026-12-05 | **Where the app starts the first time.** If no journal has been picked yet on the device or for the account, and you haven't written anything of your own, the app starts on **My Journal** (so its page lists the journals shared with you) instead of All journals. Everyone else still starts on All journals or the journal they last picked. | [#85](https://github.com/lycharp/PaulRemembers/pull/85) |
| 2026-12-05 | **Shared with you on the empty Journal page.** When your own journal is empty and someone has shared journals with you, the page lists them first: the owner's icon, the journal's name, "Shared by … · you can read/edit", how many entries, and an **Open** button. "My Journal is empty" with New entry and Import stays below. The old **Journals ▾** button on that page is gone; the journal's name at the top is the switcher, like the Journal and Calendar pages. Only Insights keeps a button. | [#84](https://github.com/lycharp/PaulRemembers/pull/84) |
| 2026-12-05 | **"What's new" pop-up** announcing Appearance: Light/Dark and Text size can be changed right inside it, plus **Done**, **Open Account Settings** (Paul's wording) and **Don't show this again**. Shows once each time the app opens, after loading, never over the tour or another pop-up; brand-new people get the tour first and this the next time. "Don't show this again" is remembered on this device only. Built to be reused for future news (new id = everyone sees it again). | [#83](https://github.com/lycharp/PaulRemembers/pull/83) |
| 2026-12-05 | **Text size** on the Account page, under Appearance: Automatic, Normal, Large, Larger, Largest (1×, 1.15×, 1.3×, 1.5×). Saved on this device only. Automatic follows the iPhone/iPad text size (capped at 1.5×); other devices stay Normal. Text, icons and buttons grow together; bottom bar labels stop growing so they still fit; photos and videos stay the same size. | [#82](https://github.com/lycharp/PaulRemembers/pull/82) |
| 2026-12-05 | The separate **Journals ▾** button on the Journal and Calendar pages is gone. The journal's name at the top is now the button, with a small round arrow after it. On iPhone it opens the journal list from the bottom; on a computer, a small menu under the name. Insights and the empty Journal page keep their button. With only one journal the name is plain. | [#81](https://github.com/lycharp/PaulRemembers/pull/81) |
| 2026-12-04 | In the entry editor, **Save** is grey until you type or change something (title, writing, photo, mood, place, date or journal), then lights up: bright purple with a glow on a computer, white with a glow on the purple bar on iPhone. Same in dark and light mode. Save still works while grey. | [#80](https://github.com/lycharp/PaulRemembers/pull/80) |
| 2026-12-04 | Version 5.0: Account holds Account & Sync, Your name and icon, Appearance and Lock (Appearance and Lock also show when signed out). Settings holds My Journals, Shared Journals, Backup, Install, Erase and About. | [#79](https://github.com/lycharp/PaulRemembers/pull/79) |
| 2026-12-04 | My Journals lists the people each journal is shared with right under it (Can read / Can edit, Send again, Remove). New shares use a "Share a journal" button at the bottom, or "Share" next to a journal: pick the journal, type the email, choose Can read or Can edit, Send invite. | [#79](https://github.com/lycharp/PaulRemembers/pull/79) |
| 2026-12-04 | Shares show "Not opened yet" or "Opened" (when the person first opens the journal). Paul asked about a real Accept step and decided to skip it for now: it adds one more thing for friends to miss. Needs setup.sql. | [#79](https://github.com/lycharp/PaulRemembers/pull/79) |
| 2026-12-04 | Shared Journals has its own panel, with Leave to remove a journal someone shared with you. Needs setup.sql. | [#79](https://github.com/lycharp/PaulRemembers/pull/79) |
| 2026-12-04 | Insights and Import leave the bottom bar (and the computer sidebar). Insights opens from Account, Import from Settings; each page has a back button. Order: Account = Account & Sync, Your name and icon, Appearance, Lock, Insights. Settings = Admin, My Journals, Shared Journals, Backup, Import, Install, Erase, About. | [#79](https://github.com/lycharp/PaulRemembers/pull/79) |
| 2026-12-04 | The journal screen filters (All, Bookmarked, Photos & videos, Places) stay on one line: on phones they drop their icons, and slide sideways if they still don't fit. | [#79](https://github.com/lycharp/PaulRemembers/pull/79) |
| 2026-12-04 | Backups are made and restored a piece at a time, so a big journal (lots of videos) doesn't run an iPhone out of memory and crash the page. While a backup is being made, a bar shows how far along it is ("Making your backup… 50% (209 MB of 419 MB)"). Each backup is still one .zip file, and old backups still restore. | [#78](https://github.com/lycharp/PaulRemembers/pull/78) |
| 2026-12-04 | On iPhone and iPad, a backup takes two taps: **Download backup** makes the file, then **Save backup** opens the Share sheet, where you choose Save to Files. The daily backup bar works the same way. A plain download doesn't work in the iPhone home-screen app (the screen flashes and nothing is saved). Computers are unchanged. | [#77](https://github.com/lycharp/PaulRemembers/pull/77) |
| 2026-11-29 | Open a photo or video in an entry (full screen) to get a button in the top left: **Download** on a computer (goes to Downloads, named like "Paul Remembers 2026-10-12 18.40.jpg"), **Save** on iPhone (opens the Share sheet; select Save Image or Save Video). Works in shared journals too, for anyone who can read. Voice recordings have no download button. | [#76](https://github.com/lycharp/PaulRemembers/pull/76) |
| 2026-11-26 | Password and passcode boxes have an eye button: select it to show what you typed, select again to hide. Always starts hidden. On sign in, create account, choose a new password, and the lock screen. Edge's own eye is hidden so there is only one. Setting the passcode in Settings still uses the browser's pop-up (it already shows what you type). | [#76](https://github.com/lycharp/PaulRemembers/pull/76) |
| 2026-11-24 | On a computer, Enter posts a comment (or saves an edit) and Shift+Enter starts a new line; on iPhone, Return makes a new line and you select Post. Any button reached with Tab gets a thick purple ring with a small gap (keyboard only, not mouse clicks). | [#75](https://github.com/lycharp/PaulRemembers/pull/75) |
| 2026-11-24 | Comments on entries in shared journals, as chat bubbles (layout C): yours in purple on the right, others on the left with name and icon. Always on, for anyone who can read or edit. You can edit (shows "edited") or delete your own; the journal owner can delete anyone's. 💬 count on journal cards. Comments are deleted if the journal stops being shared with everyone. Needs the latest supabase/setup.sql run once. | [#74](https://github.com/lycharp/PaulRemembers/pull/74) |
| 2026-11-24 | Every delete or remove asks "Are you sure? This cannot be undone." in the app's own pop-up. Remove admin and Block skip the "cannot be undone" line, because they can be undone. | [#72](https://github.com/lycharp/PaulRemembers/pull/72) |
| 2026-11-24 | Deleting a journal: first choose to move its entries to another journal, move them to "Orphaned Entries", or delete them completely. "Orphaned Entries" is made only when needed and is listed last under "System journals". | [#72](https://github.com/lycharp/PaulRemembers/pull/72) |
| 2026-11-24 | The × on a photo, video or recording while editing also asks first. Deleting a recording keeps its transcript. | [#72](https://github.com/lycharp/PaulRemembers/pull/72) |
| 2026-11-24 | Emoji reactions ❤️ 😂 😮 😢 👍 👎, in shared journals only, for anyone who can read or edit. Select again to take yours off. Hover or press and hold to see who reacted. Counts show on journal cards. | [#71](https://github.com/lycharp/PaulRemembers/pull/71) |
| 2026-11-24 | Upgrade Supabase to Pro ($25 a month) before inviting about 10 people. Keep the Spend Cap on. Pro never pauses, so the "keep awake" job from #17 is no longer needed (it does no harm). | Project chat |
| 2026-11-22 | The welcome page shows the Paul Remembers video (widescreen on computers, tall on phones). | [#69](https://github.com/lycharp/PaulRemembers/pull/69) |
| 2026-11-20 | Never show a blank screen while opening. Refresh after an update returns to the same page. | [#68](https://github.com/lycharp/PaulRemembers/pull/68) |
| 2026-11-20 | Version 4.0: the app sends invite emails itself, from "Paul Remembers &lt;invites@poquitoware.com&gt;" (via Resend). The sender gets a copy and replies go to them. Limit of 20 invites a day per person. If sending fails, the old Gmail / Outlook / Yahoo / Copy choices show. | [#67](https://github.com/lycharp/PaulRemembers/pull/67) |
| 2026-11-20 | The passcode lock covers the whole app on that device. It keeps casual eyes out and does not encrypt. People you share with never need it. | [#66](https://github.com/lycharp/PaulRemembers/pull/66) |
| 2026-11-20 | Shared entry links show the Paul Remembers name, who shared it, and how to ask to join (email poquitoware@gmail.com with your name and location). | [#65](https://github.com/lycharp/PaulRemembers/pull/65), [#66](https://github.com/lycharp/PaulRemembers/pull/66) |
| 2026-11-19 | An entry needs a title before it can be saved. Cancel asks "Throw away your changes?" only when something changed. | [#63](https://github.com/lycharp/PaulRemembers/pull/63), [#64](https://github.com/lycharp/PaulRemembers/pull/64) |
| 2026-11-19 | "Done" is called "Save" in the editor. | [#63](https://github.com/lycharp/PaulRemembers/pull/63) |
| 2026-11-19 | No + or New entry on journals you can only read. Can read / Can edit can be changed for each person after sharing. | [#63](https://github.com/lycharp/PaulRemembers/pull/63) |
| 2026-11-19 | Journals you've shared out get the shared sign and a "Shared with …" line. The left side can be dragged wider on a computer. | [#64](https://github.com/lycharp/PaulRemembers/pull/64) |
| 2026-11-19 | Look C: soft lavender colours, and a white page with a thick purple border and an EDITING strip while writing. Settings → Appearance: Automatic, Light or Dark, saved on each device. | [#62](https://github.com/lycharp/PaulRemembers/pull/62) |
| 2026-11-18 | Journals are grouped as "My journals" then "Shared with me", and shared journals get a two-people sign. On iPhone, a "Journals ▾" button opens a list from the bottom. | [#61](https://github.com/lycharp/PaulRemembers/pull/61) |
| 2026-11-18 | Shared journals show the owner's name in front, like "Sam · My Journal". The share email is shorter for people who already have an account. | [#60](https://github.com/lycharp/PaulRemembers/pull/60) |
| 2026-11-18 | Admin page for admins only. It shows counts and dates only, never what anyone wrote. Block pauses an account and deletes nothing. There is no account deletion. You can't remove your own admin rights. | [#59](https://github.com/lycharp/PaulRemembers/pull/59) |
| 2026-11-18 | Others can share only with people already in the app. Otherwise they "Ask Paul to invite them", and Paul approves or declines on the Admin page. People who are shared a journal may also make their own journals. | [#59](https://github.com/lycharp/PaulRemembers/pull/59) |
| 2026-11-18 | To request an invite, people email PoquitoWare@gmail.com. | [#59](https://github.com/lycharp/PaulRemembers/pull/59) |
| 2026-11-18 | Everyone must pick a name and an icon before using the app. | [#58](https://github.com/lycharp/PaulRemembers/pull/58) |
| 2026-11-18 | Show a progress bar while syncing, and download photos and videos 4 at a time. | [#57](https://github.com/lycharp/PaulRemembers/pull/57) |
| 2026-11-17 | Version 3.0: show who wrote what in shared journals, with each person's name and icon on entries. Bookmarking doesn't count. Private journals show nothing. | [#56](https://github.com/lycharp/PaulRemembers/pull/56) |
| 2026-11-17 | Move the app to paulremembers.poquitoware.com, because Google won't accept a github.io home page. The app still works at the old address too. | [#52](https://github.com/lycharp/PaulRemembers/pull/52) |
| 2026-11-17 | The tour includes "Put it on your Home Screen" on iPhone and iPad. | [#54](https://github.com/lycharp/PaulRemembers/pull/54), [#55](https://github.com/lycharp/PaulRemembers/pull/55) |
| 2026-11-16 | Signed out, the app opens on the public welcome page, with a Sign in button and a splash screen. | [#51](https://github.com/lycharp/PaulRemembers/pull/51) |
| 2026-11-16 | Remove "Speak to write". This became Version 2.0. | [#44](https://github.com/lycharp/PaulRemembers/pull/44) |
| 2026-11-16 | Transcripts can be deleted (the recording stays). Voice notes play right on journal cards. Transcript tools live in Edit. | [#45](https://github.com/lycharp/PaulRemembers/pull/45), [#46](https://github.com/lycharp/PaulRemembers/pull/46) |
| 2026-11-16 | Contact is by email (PoquitoWare@gmail.com), not GitHub issues. | [#47](https://github.com/lycharp/PaulRemembers/pull/47) |
| 2026-11-16 | Weekly backup reminder if a device hasn't backed up for 7 days. iPhone daily backups are named by weekday, so at most 7 are kept. | [#37](https://github.com/lycharp/PaulRemembers/pull/37), [#39](https://github.com/lycharp/PaulRemembers/pull/39) |
| 2026-11-16 | A round purple + for a new entry, on computers as well as phones. | [#41](https://github.com/lycharp/PaulRemembers/pull/41) |
| 2026-11-14 | A public welcome page, and the Google verification file, which must never be deleted (also kept in the lycharp.github.io repo). | [#36](https://github.com/lycharp/PaulRemembers/pull/36) |
| 2026-11-13 | Sign-up is invite-only, and everyone must sign in. Single-entry links stay readable by anyone with the link. | [#35](https://github.com/lycharp/PaulRemembers/pull/35) |
| 2026-11-13 | Going back from an entry returns to the same spot in the list, with search and filter kept, and no outline. | [#34](https://github.com/lycharp/PaulRemembers/pull/34) |
| 2026-11-11 | Links show as a short "🔗 site name" label. Nothing is looked up online. | [#33](https://github.com/lycharp/PaulRemembers/pull/33), [#53](https://github.com/lycharp/PaulRemembers/pull/53) |
| 2026-11-10 | New entries start in the Title. | [#32](https://github.com/lycharp/PaulRemembers/pull/32) |
| 2026-11-10 | Backups leave out journals other people shared with you. File names include the account. | [#30](https://github.com/lycharp/PaulRemembers/pull/30) |
| 2026-11-10 | Daily backup at a chosen time, a restore that lets you select which journals, and sharing saved in backups. | [#29](https://github.com/lycharp/PaulRemembers/pull/29) |
| 2026-11-09 | Bookmarks on journals shared with you are kept on your device only, so the owner's journal never changes. | [#28](https://github.com/lycharp/PaulRemembers/pull/28) |
| 2026-11-09 | "A new version is ready" bar, checked only when the app opens. It never reloads by itself, so unsaved writing is safe. | [#27](https://github.com/lycharp/PaulRemembers/pull/27) |
| 2026-11-09 | Send invite offers Gmail, Outlook.com, Yahoo, your email app, or Copy. (Replaced by automatic emails in #67.) | [#25](https://github.com/lycharp/PaulRemembers/pull/25), [#26](https://github.com/lycharp/PaulRemembers/pull/26) |
| 2026-11-07 | Videos over 50 MB are made smaller in the browser so they can sync. Videos show a snapshot picture. | [#22](https://github.com/lycharp/PaulRemembers/pull/22), [#24](https://github.com/lycharp/PaulRemembers/pull/24) |
| 2026-11-06 | You can paste a copied photo into an entry. | [#19](https://github.com/lycharp/PaulRemembers/pull/19), [#20](https://github.com/lycharp/PaulRemembers/pull/20) |
| 2026-11-05 | The app is called "Paul Remembers". | [#15](https://github.com/lycharp/PaulRemembers/pull/15) |
| 2026-11-05 | The About box tells the PoquitoWare story in Paul's own words, exactly as he wrote it. | [#16](https://github.com/lycharp/PaulRemembers/pull/16) |
| 2026-11-05 | A scheduled job keeps the free Supabase project from pausing. (Not needed since Pro, 2026-11-24.) | [#17](https://github.com/lycharp/PaulRemembers/pull/17) |
| 2026-11-03 | "Erase" removes data from this device only. "Delete for good" removes it everywhere, and offers a backup first. | [#13](https://github.com/lycharp/PaulRemembers/pull/13) |
| 2026-11-03 | Help page, a guided tour shown once, and "Keep me signed in". | [#12](https://github.com/lycharp/PaulRemembers/pull/12) |
| 2026-11-03 | Importing skips duplicates only within the journal you chose. | [#11](https://github.com/lycharp/PaulRemembers/pull/11) |
| 2026-11-02 | Privacy policy and terms pages. | [#9](https://github.com/lycharp/PaulRemembers/pull/9) |
| 2026-11-02 | "Brought to you by PoquitoWare" in the sidebar, opening the About box. | [#7](https://github.com/lycharp/PaulRemembers/pull/7), [#8](https://github.com/lycharp/PaulRemembers/pull/8) |
| 2026-11-02 | Sign-in, sync and sharing use Supabase. Sign in with email or Google. Share a journal as Can read or Can edit, or share one entry by private link. | [#3](https://github.com/lycharp/PaulRemembers/pull/3), [#4](https://github.com/lycharp/PaulRemembers/pull/4) |
| 2026-11-02 | Several journals, and photos are never cropped. | [#2](https://github.com/lycharp/PaulRemembers/pull/2) |
| 2026-11-01 | An installable web app that works on Windows and iPhone, not a native iPhone app. Modelled on Apple's Journal, with import from its export. | [#1](https://github.com/lycharp/PaulRemembers/pull/1) |

## Things we said no to

| Date | Idea | Why not |
|---|---|---|
| 2026-12-05 | Opening a shared journal straight away the first time someone invited opens the app. | Paul chose to show the shared journals on the empty page instead ([#84](https://github.com/lycharp/PaulRemembers/pull/84)). |
| 2026-11-16 | "Speak to write" microphone button. | Paul decided to drop it ([#44](https://github.com/lycharp/PaulRemembers/pull/44)). |
| 2026-11-11 | Link preview cards. | They needed an outside service. The short 🔗 label is simpler and works offline. |
| 2026-11-10 | Keeping deleted journals for 7 days. | The 7 daily backups already cover it. (Changed 2026-12-13: deleted things now wait 30 days in Recently deleted, [#90](https://github.com/lycharp/PaulRemembers/pull/90).) |
| 2026-11-10 | Showing the full folder path in the backup log. | Browsers only tell a website the folder's name. |
| 2026-11-18 | Deleting accounts from the Admin page. | Block is enough, and it deletes nothing. |

## Waiting for Paul

| Date | Question |
|---|---|
| | Nothing right now. |
