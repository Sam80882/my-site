# my-site

Streak: a personal habit tracker worth 10 points a day, with a login, a daily check-in, a calendar and stats. It's hosted on Netlify.

- `frontend/` has the HTML, CSS and JavaScript that run in the browser.
- `netlify/functions/api.mjs` is the backend, a Netlify Function at `/api/*`. It handles login, saving days and locking past days. Data is stored in the Supabase table `daily_points`, which only this function can reach (RLS on, no policies, service role key).

- `database/setup.sql` creates that table. Run it in the Supabase SQL editor before deploying. It's safe to run again after it changes.

## Netlify settings

In **Site configuration → Environment variables**, add:

| Variable | Example | Notes |
| --- | --- | --- |
| `STREAK_USERNAME` | `sharath` | Your login ID (required; capitals don't matter) |
| `STREAK_PASSWORD` | a strong password | Your password (required) |
| `SUPABASE_URL` | `https://xxxx.supabase.co` | Supabase → Project Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | the service_role key | Secret, server-only; never put it in code |
| `SESSION_SECRET` | any long random text | Optional extra secret for login cookies |

The login stays in Netlify, not in the code, because this repo is public. The start date (`START_DATE`) and timezone (`TIMEZONE`) are set at the top of `netlify/functions/api.mjs`.

Then trigger a new deploy. Build settings come from `netlify.toml`, so no build command is needed.

## Run locally (needs Node.js)

```powershell
npx netlify-cli dev
```

Put the same variables in a `.env` file first (git-ignored), for example `STREAK_USERNAME=sharath`.

## How it works

Tracking starts on 17 December 2026.

| Habit | Points |
| --- | --- |
| Physical activity | Yes +2, No 0 |
| Abs | Yes +1, No 0 |
| Streak | Yes +2, No −2 |
| Avoided junk food | Yes +1, No 0 |
| Avoided sugar | Yes +1, No 0 |
| Protein intake | 1 or 2 (No is 0) |
| Body or skin care | Yes +1, No 0 |

A perfect day is 10 points. The values are in `HABITS` in `frontend/app.js` and `YES_NO` in `netlify/functions/api.mjs`; change both together.

- **Saving:** every tap saves by itself. Tap the same answer again to clear it. A day can be filled in bit by bit.
- **Calendar:** each day shows its total points. Tap any day from the start date to today to fill it in or change it.
- **Locking:** once a day is over and all seven are answered, it can be locked. Locked days can't be changed. A day you don't lock locks by itself: it can be changed for 7 days after it, so 17 Dec locks on 25 Dec, filled in or not (`AUTO_LOCK_DAYS` in `api.mjs`).
- **Stats:** total and average points, perfect days, current and best streak, points by day and each habit.

## One account

There is a single login, set by `STREAK_USERNAME` and `STREAK_PASSWORD` in Netlify. To change either, edit it there and redeploy; every device is logged out. Your days are kept, because they are saved under a fixed label (`OWNER` in `api.mjs`) and not under the login ID.
