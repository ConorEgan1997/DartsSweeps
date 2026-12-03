# Darts Sweepstake

A web app for running a friendly PDC World Championship sweepstake: a live colour-coded
"who has who" grid, the prize pot and leaders, the full fixtures bracket, and a visual,
truly random two-wheel draw that everyone can watch live or replay afterwards.

Static site (no build step) on **GitHub Pages**, with data in its own free **Supabase** project.

## How it works

- **Everyone** can open the site and see the standings, fixtures and the draw. They don't need an account.
- **The organiser** signs in (footer → *Admin sign in*) to add participants and players, run the draw, and enter scores.
  Only accounts listed in the `admins` table can change anything. This is enforced by the database, not just hidden buttons.

### The draw

Each category (PDC top 40, Pro Tour, International qualifiers) is drawn separately, whenever you like:

1. **Wheel 1** spins to pick a participant.
2. **Wheel 2** spins to pick that participant's darts player.
3. The darts player leaves wheel 2. The participant stays on wheel 1 until they have two players in that category.

Every spin uses `crypto.getRandomValues` (the browser's cryptographic random number generator) with rejection
sampling, so each slot is exactly equally likely (see `js/rng.js`). Each spin is saved straight away with the wheel as it
stood (who was on it, in what order, where the pointer landed), so **The draw → Watch the replay** shows exactly the
same spins. Anyone with the page open during the draw sees the spins live.

### Fixtures and results

The 2026/27 first-round draw is included in bracket order (`js/draw-2026-27.js`). Enter the sets for each match
(and optionally each player's match average) on **Fixtures**:

- The winner moves into the next round automatically.
- The loser is marked out in that round, and the grid colours update.
- A player's tournament average is the mean of their match averages and is used as the tie-breaker.

**Check results on Wikipedia** (Fixtures page, admin only) reads the tournament's Wikipedia page, which volunteers update within minutes of each match. It lists anything new or different from what you entered. You can then take all of Wikipedia's results, or only fill the gaps and keep your own scores. The page name is set in Settings.

Players are matched to the bracket by name (ignoring accents and case). The Players and Fixtures pages warn you about any that don't match.

### For friends

- **This is me:** each person picks their name once on their own phone. Their card goes to the top and is highlighted, and Fixtures can show just **My players**.
- **Share image** makes a picture of the prizes and the whole "who has who" grid to post in the group chat (or **Copy text**).
- **Add to Home Screen:** the site works as an app with its own dartboard icon. On iPhone, tap Share and then "Add to Home Screen". On Android, use the **Install app** button at the bottom of the page.

### Prizes

Default split: 50% to whoever holds the **world champion**, 25% for the **best Pro Tour** pick and 25% for the
**best international qualifier** (furthest round, then highest average). If two people are still level after that, the prize is split equally. Change the split under Settings.

The **Payouts** box on the Standings page shows each prize as it's settled and who gets what in total. Signed in, you also see who hasn't paid yet.

## Setup (about 10 minutes, all free)

1. **Create a new Supabase project** at [supabase.com](https://supabase.com). Use a separate project, not Oche's.
2. **SQL Editor** → paste and run [`supabase/schema.sql`](supabase/schema.sql).
3. **Authentication → Users → Add user** → your email and a password (tick *Auto confirm*).
4. Back in the **SQL Editor**, make that login the admin (use your email):
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'you@example.com' on conflict do nothing;
   ```
5. **Authentication → Sign In / Providers** → turn **off** *Allow new users to sign up* (nobody else needs an account).
6. **Project Settings → API**: copy the *Project URL* and the *publishable* (anon) key into [`js/config.js`](js/config.js), then commit.
7. In the GitHub repo: **Settings → Pages → Source: GitHub Actions**. The *Deploy to GitHub Pages* workflow publishes the
   site on every push to `main` at `https://<your-user>.github.io/<repo>/`.

Then open the site, sign in from the footer, and in **Settings** click **Load the 2026/27 draw**.

With `js/config.js` left blank the app runs in *this browser only* mode (you're always admin), which is handy for trying it out.

The **Nightly backup** workflow downloads the sweepstake every night at about 3am and saves it to `backups/` (`latest.json` plus a dated copy, but only when something has changed). This also stops the free Supabase project pausing. To restore one, download the file and use **Settings → Backup → Load a backup file**.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `css/app.css` | The page |
| `js/app.js` | Standings, fixtures, the draw, admin pages |
| `js/wheel.js` | The dartboard wheel (canvas) |
| `js/rng.js` | Unbiased cryptographic random numbers |
| `js/store.js` | Supabase / local storage |
| `js/draw-2026-27.js` | 2026/27 first-round bracket |
| `supabase/schema.sql` | Tables and security rules |

Local preview: `python3 -m http.server` in this folder, then open http://localhost:8000.
