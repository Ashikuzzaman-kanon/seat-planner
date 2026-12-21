# Browser checks

Scripts that drive the running web app in Chrome (through `puppeteer-core`, so
no browser is downloaded — the installed Chrome is used) at laptop and phone
widths, and check what a person would see.

| Script | What it checks |
|---|---|
| `audit-ui.js` | Every page, and the pages linked from them, at both widths: no browser errors, nothing scrolls sideways, every icon-only button has hover text. Screenshots in `shots/`. |
| `dialogs.js` | Every dialog opens, fits on a phone, and closes. |
| `flow.js`, `flow2.js` | The booking flow from search to tickets. |
| `demo-ui.js` | Administration → Demo Data: populate, watch it run, read the result, delete. |
| `subscriptions-ui.js` | Subscriptions as three people: a manager creates one, a passenger asks for it on so many devices, a reviewer approves it for a week with counts of their own, devices check in from outside and the reviewer notes, blocks and removes them, the passenger cancels; the subscription's own rules on app versions while it runs; then the platforms. Not part of `npm run all` — see below. |
| `subscription-continue-ui.js` | Continuing subscriptions that ended: a reviewer continues one the person cancelled themselves (warned so, as long as last time, the devices it had); the person, after it is cancelled again, asks to continue it; the reviewer sees the request is a continuation and approves it; the subscribers list says how often it was continued; at phone width. Keeps a subscription of its own, E2E Continue, closed between runs. |
| `people-ui.js` | Profiles and restriction: a name opens the profile; restrict an account with a reason, see it refused at sign-in and by the subscription check, lift it; the same for several at once from Users; the profile window on a phone. Restricts and lifts `unittest-target@example.com`. |
| `plans-ui.js` | Changing an approved seat plan: Edit opens an editable copy while the plan stays in use, the copy is approved back into the plan from Approvals, a second is thrown away; the plan page at phone width. Works on EKOTA EXPRESS (705) coach GHA and leaves it as it was. |
| `plan-editor-ui.js` | The seat plan editor on a new plan: rows from a pattern; a row and the whole plan mirrored left to right; undo and redo, by button and key; two seats swapped with two; a number typed twice and the checks saying so; every seat changed at once; arrows, Delete and Space; rows duplicated, copied and pasted; numbering from 101 with a prefix, snaking; asked before leaving unsaved; saved and opened again; the layout saved to two more coaches; Select several on a phone. Deletes the plans it made. |
| `plan-templates-ui.js` | Templates and clashes: saving into another plan’s coach opens the choices — its coach number changed, it moved to templates, an approved one replaced through approval (the old layout kept as a template), mine kept as a template — each saving mine after; one a train uses cannot be moved; the Templates list, a template moved back (and refused while its coach is taken), a plan moved to templates from the list, a template made into a plan; a template’s page. Deletes what it made. |
| `plan-copy-train-ui.js` | Copy a train’s plans: the dialog from Seat Plans, a train to copy from and one to copy to; every approved coach listed and ticked, a coach the other train has already unticked and said; a coach number changed; copied as drafts and said coach by coach; then one taken coach given a new number (which ticks it) and submitted — approved at once for an approver; at phone width. Makes two trains of its own and removes them with their plans. |
| `public-ui.js` | Seat Allocation for everyone: the sign-in page's button, the public page and its notice, the free searches and the invitation to sign in, signing in and carrying on, a passenger in the app, a manager's view of the visits (on the Requests tab), switched off; at phone width. Start the API with Cloudflare's test keys (`TURNSTILE_SITE_KEY=1x00000000000000000000AA TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`) to take the bot check too. Puts the settings back. |
| `allocation-ui.js` | Operations → Seat Allocation: the from / to / train / class filters, everything shown, a train as a grid, a count typed in and emptied again, the counts sheet read back and not applied, a file that is not a census refused; at phone width; a passenger without the permission. Needs allocation data uploaded; leaves it as it was. |
| `requests-ui.js` | Seat Allocation → Requests: today's count on the tab, the searches grouped by one field then two, a row broken down further, a bar of the chart chosen, every request counted, one by one, the CSV, the public page's view beneath; the admin role with the Requests alone, a passenger with none; at phone width. Needs allocation data uploaded and the public page off; its own searches are recorded. |
| `audit-analysis-ui.js` | Audit Log → Analysis: the Log and Analysis tabs, the totals, a bar a day and the weekday × hour grid; grouped by hour, a square chosen, a row broken down by person; operations and two people picked, side by side; the last hour in five-minute steps; refreshing every 30 seconds; events one by one; the CSV; a passenger without it; at phone width. Needs a document store (MongoDB) with some audit events — `docker compose up mongo` gives one. |
| `usage-ui.js` | Subscriptions → Usage: the manager picks whose apps record (an upload while nobody is is refused), a subscriber's app sends a batch, and the tab shows it — the figures, a bar a day, how runs ended, sign-ins from the tool (let in, a wrong password, an email with no account), the device narrowed to, a booking run step by step, the device's events, one account picked by name; at phone width; the admin role with the figures but not the choice, a passenger with no tab. Makes a subscription of its own and closes it, removes its device, puts back whom the apps record; what the app sent stays. |
| `feature-switches-ui.js` | Settings → Features: Wallet off for everyone with a message, Book a Ticket off for one passenger; the menu, header, Home page and account menu follow, the addresses show the notice, Home off lands on the next tab, an open page catches up; at phone width. Switches everything back on. |
| `railway-sync-ui.js` | Railway Data → Check with the railway, review, Apply — against a stand-in railway the script runs, then the original timetable applied back. Start the API with `RAILWAY_SOURCE_URL=http://127.0.0.1:47330/train-routes RAILWAY_PAUSE_MS=0`, with the railway data loaded. |
| `test-wake.js` | A sleeping API (simulated): the "Starting the server…" notice, one wake-up for many refused requests, staying signed in when it cannot be woken. |
| `test-phase2-ui.js`, `test-proxy.js` | The network screens; the web app's `/api` proxy. |
| `shoot.js` | Screenshots of chosen pages: `node shoot.js <label> /dashboard /dashboard/book`. |

## Running them

1. Start the API and the web app locally with the development data (README →
   Running it locally), including `npm run seed:unittestusers` — the checks
   sign in as `unittest-super1@example.com`.
2. Build and start the web app as it runs in production (`npm run build` then
   `npm start` in `frontend/`): some checks look at timing a dev server distorts.
3. Here: `npm install`, then `npm run all`, or any single script with `node`.

Settings, all optional (see `config.js`):

| Variable | Default |
|---|---|
| `E2E_WEB` | `http://localhost:3000` |
| `E2E_API` | `http://localhost:4000/api/v1` |
| `CHROME_PATH` | The usual Chrome location for Windows, macOS or Linux |

`demo-ui.js` steps aside if demo data is populated on purpose, and leaves the
database as it found it.

`subscriptions-ui.js` creates a subscription with a name of its own on every
run and closes it at the end. A subscription somebody has asked for cannot be
deleted, so each run leaves a closed one behind — which is why it is run by
name (`npm run subscriptions`) and is not in `npm run all`.
