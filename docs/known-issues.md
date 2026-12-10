# Known issues

- **Oversize body via nginx:** nginx's default 1 MB limit returns its own HTML 413 instead of the app's JSON 413.
- **Scaling burst:** right after `make scale`, nginx's 5s DNS cache (`valid=5s`) can send a burst to a single replica.
- **pnpm version:** the repo needs pnpm 9 but `packageManager` is not pinned, so a newer global pnpm may be picked up (use `PNPM="corepack pnpm@9"`).
- **Startup log line:** the JSON "Server started" line from PR 1 was never observed at runtime.
