# Rehearse before a meeting

Soundcheck can watch a local iCalendar export or a private HTTPS calendar subscription. Each matching meeting triggers the **same plan**. Give your demos a specific title tag such as `[Floe]` so unrelated invitations won't start a rehearsal. Use a trusted calendar and a dedicated test tenant. Anyone who can add matching meetings can cause this plan to run.

## Try a local export first

Save an iCalendar export outside the project. Include a timed event called `[Floe] Renewal` starting 20 minutes from now. From the repository, start the built-in practice demo with a 15-minute lead.

```sh
npm start -- --calendar "$HOME/Downloads/meetings.ics" --keyword "[Floe]" --lead 15
```

Open the local address printed in your terminal. You should see a rehearsal scheduled about five minutes from now. Keep the process running and your computer awake. Closing the tab is fine. A calendar export is a snapshot. Replace the file when meetings change.

After checking a real plan manually, add its filename before the flags.

```sh
npm start -- demo.local.json --calendar "$HOME/Downloads/meetings.ics" --keyword "[Floe]" --lead 15
```

## Use an automatically updated feed

A private iCalendar subscription URL can expose your whole calendar. Use an approved read-only subscription. Keep its URL out of commands, files, screenshots and logs. For example, in Bash you can paste it at a hidden prompt.

```bash
read -rsp "Private HTTPS iCalendar URL " SOUNDCHECK_CALENDAR_URL
echo
export SOUNDCHECK_CALENDAR_URL
npm start -- demo.local.json --calendar env --keyword "[Floe]" --lead 15
unset SOUNDCHECK_CALENDAR_URL
```

Use `--calendar env:WORK_ICS` to read a different environment variable. Only direct HTTPS feeds are supported. Redirects, interactive sign-in pages and embedded username/password credentials are rejected. Never expose the feed variable in a plan's fill action. Run only plans you trust.

## Scheduling behavior

- The keyword defaults to `demo`. Matching is a case-insensitive substring search in event titles. Descriptions, links, attendees and attachments never choose a plan.
- The lead defaults to 15 minutes. Choose an integer from 1 through 1,440. The desk shows the next **rehearsal** time.
- Soundcheck looks ahead 14 days and refreshes every five minutes and at the scheduled start. If the source is unavailable, the previous schedule is discarded and a retry follows in five minutes.
- Cancelled events and all-day entries are skipped. UTC times, embedded time zones and IANA names such as `America/New_York` are supported. Floating times use this computer's local zone. Check unfamiliar time zones against the displayed time.
- Daily, weekly, monthly and yearly recurrences support excluded dates and individual moved or cancelled occurrences. Use separate events for edits that change an entire series from a particular date. Very large or complex feeds may exceed the 5 MiB file limit, 20,000 occurrences per series or five-second parsing budget.
- Starts more than a minute late are skipped. Meetings sharing a start time trigger one run per plan. Soundcheck claims the slot before launch, so a restart, a busy desk or a failed run will not automatically repeat a business action. Use **Rehearse** for manual recovery.
- The source stays on this computer apart from requests to the configured calendar provider. Calendar status contains times, the lead and generic errors. Empty files in the plan's local calendar folder track meeting start timestamps to prevent duplicates. They expire a day after the meeting during the next successful refresh. Titles, attendees and URLs do not appear in those files or in the dashboard.
- Stop the terminal process to stop monitoring. Reopen it with the same flags to resume.
