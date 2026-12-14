> Plan document from 2026-12-13, with Paul's comments added 2026-12-14 (online copy: https://claude.ai/artifact/FKshSCkraeF4fw3dEKSZNM). Paul OK'd it on 2026-12-14 and took both recommendations: delete only the journals nobody else wrote in (list the rest under Kept journals), and delete their own journals automatically after the waiting time. Part 1 was built in [#92](https://github.com/lycharp/PaulRemembers/pull/92) (Version 6.0); Part 2, the Activity log and the 7/15/30-day setting in the PR that added this file. Where this plan says "30 days", it is now the Admin page's "Keep deleted things for" (7, 15 or 30 days).

# Plan: whole-journal restore and removing people

Dec 13, 2026 · Paul

## Short answers

This is a medium-to-large change. I recommend two PRs: first "a journal restores whole", then "remove and restore a person". The answers below describe the app as it is today (checked in the code).

- **Does a restored journal get its shares back?** No. Deleting a journal ends its sharing first, and nothing keeps the list.
- **Are comments restored?** For one entry, yes, because they are never removed. For a whole shared journal, no. When a journal stops being shared with anyone, the database deletes all its comments and reactions for good.
- **If you remove a share, do that person's entries stay?** Yes. Entries they wrote stay in the journal with their name on them.
- **Do that person's comments stay?** Yes, unless they were the last person it was shared with. Then every comment and reaction in the journal is deleted (the rule above). That goes against what you want, so the plan changes it.
- **Can an admin remove people today?** No, only Block. Block stops sign-in and deletes nothing.
- **What if someone deletes a person in the Supabase dashboard today?** It would be harmful. The database would also wipe everything they ever wrote, including entries, comments and reactions in other people's shared journals. Part 2 makes this safe.

## Part 1: a journal restores as one whole

A journal's sharing, comments and reactions are treated as part of the journal. They go into Recently deleted and the nightly backup with it, and they come back with it.

1. **Deleting a journal keeps its sharing list.** The online database saves who it was shared with, and as Can read or Can edit, alongside the journal in Recently deleted.
2. **Comments and reactions are never wiped just because sharing ends.** Today they are deleted the moment a journal has no one left to share with. Instead they stay with their entries and are hidden while the journal isn't shared. They show again if it is shared again. When the journal itself is deleted for good after 30 days, they go with it.
3. **Restore brings it all back.** You get the journal, its entries and photos, the same people with the same Can read or Can edit, and every comment and reaction. People can change the sharing afterwards, as you said. There is no "Share it again?" question.
4. **One exception:** someone who has been inactivated since (see Part 2) is not shared again. Their past entries and comments still come back.
5. **The nightly backup holds the same.** It already includes everything in its full copy. The quick copy used by "Restore from nightly backup" will add sharing, comments and reactions, so a journal restored from a backup also comes back whole.
6. **Single entries are unchanged.** An entry's comments and reactions already stay with it.

## Part 2: inactivate a person, and bring them back

On the Admin page, under People, **Block** becomes **Inactivate**, with one extra option.

**Inactivate** (asks "Are you sure?" first):

- They are signed out and can't sign in. They are taken off every journal shared with them, and the list is kept so it can be put back.
- Everything they wrote in other people's journals stays: entries, comments and reactions, with their name and icon.
- Their account record is never deleted. It stays as an inactive person, so their name keeps showing on what they wrote. This also makes deleting a person in the Supabase dashboard unnecessary.
- **Option: "Also delete their own journals to free up space"** (select it to use it). Their journals go to the admin's Recently deleted list for 30 days, then are deleted for good with their photos and videos. The Admin page shows how much space that frees.

**Showing who is inactive:** an inactive person's name and icon are greyed out everywhere they appear: on their entries, comments and reactions, in who-wrote-what, in sharing lists and on the Admin page. Hovering over them, or pressing and holding on iPhone, shows "Inactive". Their posts stay readable as normal.

**Activity log (new):** the database records every Inactivate, Reactivate, journal restore, "Delete now" and automatic 30-day deletion. Each record says who did it, to whom or what, when, and whether it worked or the error message if not. The Admin page gets an **Activity** list, newest first. Records are kept for a year. It saves names and counts only, never what anyone wrote. Today the app keeps no such log: a failed action just shows an error on screen, and nothing is recorded.

**Waiting time setting (new):** the Admin page gets one setting, **Keep deleted things for: 7, 15 or 30 days**. It applies everywhere at once: how long things stay in Recently deleted, the clock on an inactive person's journals, and how many nightly database copies are kept. It counts from when each thing was deleted, so a change applies to everything already waiting. For example, after changing from 30 to 15 days, anything deleted 20 days ago is deleted for good at the next nightly run. Before you save a shorter time, the Admin page shows how many items that will remove and asks "Are you sure?". One part can't follow the setting: Backblaze keeps old copies of changed or removed photos for 30 days, because that rule lives in Backblaze itself. Changing it there is a manual step, which docs/BACKUPS.md would explain.

**Reactivate**:

- They can sign in again, and the journals that were shared with them are shared again.
- Within 30 days, their own journals can be restored too, whole, as in Part 1, from the admin's Recently deleted list. After 30 days, the nightly backup can still bring them back for about 30 more days. After that they are gone.

**One decision for you (see the last section):** some of their own journals may be shared with other people, who may have written entries in them. Deleting those journals also deletes what the other people wrote there.

## Weaknesses

### Of this change

- **It changes old rules.** Comments and reactions would no longer be wiped when sharing ends. If you once unshared a journal to get rid of comments, they would come back if it is shared again. Comments wiped before this change can't be recovered.
- **It touches sharing, the riskiest part of the app.** A mistake in who-can-see-what rules could show a journal to the wrong person. I'd test every case on a stand-in database as before, but as before, nothing can be tested against the real Supabase until you run it.
- **Inactivating a busy person is a big operation.** If it fails partway through, it must undo itself completely. I'd build it as one all-or-nothing step in the database.
- **Only an admin can see an inactivated person's journals in Recently deleted.** Their own Recently deleted is unreachable while they can't sign in.
- **Space isn't freed straight away.** Like everything deleted, the files go after 30 days, plus up to 30 more in the backup.
- **Not tested on a real iPhone.**

### Of the app's design today

- **Deleting a person in the Supabase dashboard wipes everything they wrote anywhere.** Part 2 makes this unnecessary, and I'd change the database so it is refused instead.
- **A reader who only commented shows as "Someone"** after they are removed from a journal, because the app looks up names only for journal members and entry writers. I'd fix that in Part 1.
- **The newest change wins, judged by each device's clock.** If two people edit the same entry offline, one person's edit is lost. A device with a wrong clock can win or lose unfairly. The nightly backup keeps the earlier version for 30 nights.
- **Entries keep no edit history,** apart from the nightly copies.
- **One person holds the keys.** Your GitHub, Backblaze and Supabase accounts and the backup password are each single points of failure. A second admin, plus the password stored somewhere safe outside your password manager, would cover that.
- **A full rebuild after losing the Supabase project has never been rehearsed.** That's the "disaster drill" you are thinking about.
- **The repo is public.** The code and backup logs are visible to anyone. No journal content or keys are in them.&#32;

## Size, order and decisions

| Step | What | Size | Your part |
| --- | --- | --- | --- |
| PR 1 | A journal restores whole (Part 1), comments no longer wiped, names for readers who only commented | Medium: mostly database rules, a little app | Run setup.sql. Test: delete a shared test journal, restore it, and check the people and comments are back |
| PR 2 | Inactivate and Reactivate (Part 2), and refusing deletes in the Supabase dashboard | Medium: database plus the Admin page | Run setup.sql. Test on a spare test account |

I'd do them as two PRs, even though you usually prefer fewer. Each one changes who can see what, and smaller steps are easier to check and to undo if something goes wrong.

**Decisions for you:**

1. When an inactivated person's own journals are deleted, some may be shared with others who wrote in them. Delete everything, or keep shared journals and delete only their unshared ones? My recommendation: delete only the journals no one else wrote in. Keep the others shared and readable, and list them on the Admin page under "Kept journals of inactive people", with their size and who wrote in them. Each has two buttons: \*\*Delete\*\* (goes to Recently deleted for 30 days) and \*\*Give to…\*\* (makes someone who writes in it the new owner, so it no longer depends on the inactive person). Nothing happens to them later unless you choose.
2. What happens to an inactive person's own journals? (a) You choose each time, with "Also delete their own journals". (b) They are always deleted automatically 30 days after inactivating, unless you reactivate the person first. My recommendation: (b), as you suggested. It's simpler, nothing is lost straight away, and space is freed without you having to remember.
3. OK to build PR 1 first?
