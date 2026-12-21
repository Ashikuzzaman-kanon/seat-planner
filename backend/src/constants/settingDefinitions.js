/**
 * The settings catalogue.
 *
 * Every value a privileged role may tune is declared here once — type, bounds,
 * default and explanation — and the admin UI renders itself from the
 * declaration. Adding a tunable later costs one entry, not a migration, an
 * endpoint and a form.
 *
 * Only settings with a live consumer belong here. A setting nothing reads is
 * just a control that does nothing.
 */

const SETTING_TYPES = Object.freeze({
  INTEGER: "integer",
  DECIMAL: "decimal",
  BOOLEAN: "boolean",
  STRING: "string",
  // For a value that is a shape rather than a scalar. Refund slabs are the
  // first: the spec makes the boundaries configurable, not just the
  // percentages, and four integer keys would hardcode the very thing meant to
  // be adjustable. A definition using this type supplies its own `validate`.
  JSON: "json",
});

/**
 * Scopes exist so a value can later be overridden per train or per class
 * (§15 of the spec). Only `global` is used today; the column is present so
 * adding narrower scopes stays additive.
 */
const SETTING_SCOPES = Object.freeze({ GLOBAL: "global" });

const SETTING_DEFINITIONS = Object.freeze([
  {
    key: "auth.access_token_ttl_minutes",
    group: "Authentication",
    label: "Access token lifetime (minutes)",
    description:
      "How long an access token stays valid. Shorter means a revoked role stops working sooner, at the cost of more refreshes.",
    type: SETTING_TYPES.INTEGER,
    default: 15,
    min: 1,
    max: 1440,
  },
  {
    key: "auth.refresh_token_ttl_days",
    group: "Authentication",
    label: "Refresh token lifetime (days)",
    description: "How long a session can be renewed without logging in again.",
    type: SETTING_TYPES.INTEGER,
    default: 30,
    min: 1,
    max: 365,
  },
  {
    key: "auth.verification_code_ttl_minutes",
    group: "Authentication",
    label: "Verification code lifetime (minutes)",
    description:
      "How long an emailed verification or password-reset code remains usable.",
    type: SETTING_TYPES.INTEGER,
    default: 15,
    min: 1,
    max: 1440,
  },
  {
    key: "auth.max_failed_sign_ins",
    group: "Authentication",
    label: "Wrong passwords before sign-in is paused",
    description:
      "After this many wrong passwords in a row, the account accepts no password — at sign-in or the " +
      "subscription check — until the pause below is over. A correct password before then starts the count again.",
    type: SETTING_TYPES.INTEGER,
    default: 5,
    min: 3,
    max: 50,
  },
  {
    key: "auth.lockout_minutes",
    group: "Authentication",
    label: "Sign-in pause (minutes)",
    description:
      "How long that pause lasts, and how long a run of wrong passwords is remembered. Resetting the " +
      "password ends the pause at once; anyone already signed in stays signed in.",
    type: SETTING_TYPES.INTEGER,
    default: 15,
    min: 1,
    max: 1440,
  },
  {
    key: "trip.horizon_days",
    group: "Departures",
    label: "Rolling horizon (days)",
    description:
      "How many days of upcoming departures are kept generated. Raising it creates more departures on the next run; lowering it leaves existing ones alone.",
    type: SETTING_TYPES.INTEGER,
    default: 10,
    min: 1,
    max: 120,
  },
  {
    key: "trip.generation_enabled",
    group: "Departures",
    label: "Generate departures automatically",
    description:
      "When off, the horizon is only extended by someone pressing Generate. Useful while a timetable is being reworked.",
    type: SETTING_TYPES.BOOLEAN,
    default: true,
  },
  {
    key: "abuse.auto_hold_enabled",
    group: "Abuse",
    label: "Hold an account automatically at the threshold",
    description:
      "When off, a score that crosses the threshold still shows in the review queue but places " +
      "no hold. Off is the safe setting for a new deployment: watch what the numbers do before " +
      "letting them lock anybody out.",
    type: SETTING_TYPES.BOOLEAN,
    default: false,
  },
  {
    key: "abuse.hold_threshold",
    group: "Abuse",
    label: "Score at which an account is held automatically",
    description:
      "Deliberately high. Below this the signals go to a person; a number should only act on " +
      "its own when waiting for a human would plainly be worse.",
    type: SETTING_TYPES.INTEGER,
    default: 100,
    min: 10,
    max: 10000,
  },
  {
    key: "abuse.window_days",
    group: "Abuse",
    label: "How far back signals are counted (days)",
    description:
      "Signals age out. Somebody who was reported twice two years ago is not the same risk as " +
      "somebody reported twice last week, and a score with no window never forgives anything.",
    type: SETTING_TYPES.INTEGER,
    default: 180,
    min: 7,
    max: 3650,
  },
  {
    key: "abuse.weight_upheld_report",
    group: "Abuse",
    label: "Points for an upheld report",
    description:
      "Only reports a reviewer agreed with. An open report counts nothing, and a dismissed one " +
      "is withdrawn rather than discounted.",
    type: SETTING_TYPES.INTEGER,
    default: 25,
    min: 0,
    max: 1000,
  },
  {
    key: "abuse.weight_upheld_forgery",
    group: "Abuse",
    label: "Points for an upheld forgery report",
    description:
      "Presenting a code the railway did not issue is a different act from a name that did not " +
      "match, and the score should not pretend otherwise.",
    type: SETTING_TYPES.INTEGER,
    default: 60,
    min: 0,
    max: 1000,
  },
  {
    key: "abuse.weight_duplicate_scan",
    group: "Abuse",
    label: "Points for a ticket presented after it was used",
    description:
      "Weak on purpose. A shared screenshot looks exactly like a checker walking the train " +
      "twice, so one is worth very little and several are worth noticing.",
    type: SETTING_TYPES.INTEGER,
    default: 8,
    min: 0,
    max: 1000,
  },
  {
    key: "abuse.weight_churn",
    group: "Abuse",
    label: "Points for buying in quantity and returning nearly all of it",
    description:
      "Scaled by the proportion returned, and only counted past the ticket floor below.",
    type: SETTING_TYPES.INTEGER,
    default: 40,
    min: 0,
    max: 1000,
  },
  {
    key: "abuse.churn_minimum_tickets",
    group: "Abuse",
    label: "Tickets before churn is counted at all",
    description:
      "Four of four proves nothing — somebody may simply have had a bad month. The signal is " +
      "volume plus return rate, not either alone.",
    type: SETTING_TYPES.INTEGER,
    default: 10,
    min: 1,
    max: 1000,
  },
  {
    key: "abuse.churn_ratio_percent",
    group: "Abuse",
    label: "Return rate at which churn starts counting (%)",
    description:
      "Returning tickets is a service the railway sells. Somebody who buys forty and returns " +
      "four is a good customer; this is about returning nearly everything, repeatedly.",
    type: SETTING_TYPES.INTEGER,
    default: 70,
    min: 1,
    max: 100,
  },
  {
    key: "waitlist.enabled",
    group: "Booking",
    label: "Offer a waitlist when a journey is full",
    description:
      "When a stretch has no seats left, let passengers queue for one. A return or an " +
      "abandoned checkout is then offered straight to whoever is next, which is what makes a " +
      "demand-based return likely to pay out rather than merely possible.",
    type: SETTING_TYPES.BOOLEAN,
    default: true,
  },
  {
    key: "waitlist.offer_minutes",
    group: "Booking",
    label: "How long a waitlist offer stays open (minutes)",
    description:
      "A seat offered to the queue is held in that passenger's name for this long. Longer than " +
      "an ordinary checkout, because the passenger is not sitting at the screen waiting — but " +
      "every minute of it is a minute the seat is out of sale for everyone else.",
    type: SETTING_TYPES.INTEGER,
    default: 60,
    min: 5,
    max: 1440,
  },
  {
    key: "waitlist.max_open_offers_missed",
    group: "Booking",
    label: "Offers a passenger may let lapse before leaving the queue",
    description:
      "Each unanswered offer takes a seat out of sale for the whole offer window. After this " +
      "many, the entry is closed and the place goes to someone who will answer.",
    type: SETTING_TYPES.INTEGER,
    default: 2,
    min: 1,
    max: 10,
  },
  {
    key: "waitlist.max_entries_per_trip",
    group: "Booking",
    label: "Queue places one passenger may hold on a departure",
    description:
      "Stops one person queueing for every stretch of the same train and collecting seats they " +
      "will not use.",
    type: SETTING_TYPES.INTEGER,
    default: 2,
    min: 1,
    max: 10,
  },
  {
    key: "booking.hold_timeout_minutes",
    group: "Booking",
    label: "Seat hold timeout (minutes)",
    description:
      "How long selected seats stay reserved while a passenger pays. Too short and people lose seats mid-payment; too long and abandoned checkouts starve the inventory.",
    type: SETTING_TYPES.INTEGER,
    default: 10,
    min: 1,
    max: 120,
  },
  {
    key: "booking.max_tickets_per_booking",
    group: "Booking",
    label: "Maximum tickets per booking",
    description: "How many passengers may travel on one booking reference.",
    type: SETTING_TYPES.INTEGER,
    default: 4,
    min: 1,
    max: 10,
  },
  {
    key: "standing.fare_percent",
    group: "Booking",
    label: "Standing fare (% of the seated fare)",
    description:
      "What a connecting standing ticket costs, as a share of what a seat over the same stretch " +
      "would. A percentage rather than a flat rate because the seated fare already encodes " +
      "distance and class — a flat standing fare would badly misprice a 30km leg against a 300km " +
      "one. Capacity itself is set per coach class, on the class.",
    type: SETTING_TYPES.INTEGER,
    default: 50,
    min: 0,
    max: 100,
  },
  {
    key: "wallet.max_balance",
    group: "Booking",
    label: "Maximum wallet balance",
    description:
      "A cap on stored credit, both as an anti-abuse measure and because unbounded stored value attracts regulation.",
    type: SETTING_TYPES.INTEGER,
    default: 50000,
    min: 0,
    max: 10000000,
  },
  {
    key: "refund.convenient_slabs",
    group: "Refunds",
    label: "Convenient return deduction slabs",
    description:
      "How much is kept when a ticket is returned, by how long remains before departure. " +
      "Read as \"with at least this many hours to go, deduct this percent\". The lowest " +
      "slab should reach 0 hours, or tickets close to departure fall under the tightest rule.",
    type: SETTING_TYPES.JSON,
    default: [
      { hoursBefore: 96, deductionPercent: 10 },
      { hoursBefore: 48, deductionPercent: 25 },
      { hoursBefore: 24, deductionPercent: 50 },
      { hoursBefore: 12, deductionPercent: 75 },
      { hoursBefore: 0, deductionPercent: 100 },
    ],
    validate: validateSlabs,
  },
  {
    key: "refund.convenient_charge_min",
    group: "Refunds",
    label: "Minimum convenient-return charge (taka)",
    description:
      "A floor under the deduction, because a percentage of a very cheap ticket does not " +
      "cover the cost of handling the return. Zero means no floor.",
    type: SETTING_TYPES.INTEGER,
    default: 0,
    min: 0,
    max: 100000,
  },
  {
    key: "refund.convenient_charge_max",
    group: "Refunds",
    label: "Maximum convenient-return charge (taka)",
    description:
      "A cap on the deduction, so a long-distance fare is not penalised out of proportion. " +
      "Zero means no cap.",
    type: SETTING_TYPES.INTEGER,
    default: 0,
    min: 0,
    max: 100000,
  },
  {
    key: "refund.demand_charge_percent",
    group: "Refunds",
    label: "Demand-based return processing charge (%)",
    description:
      "Kept when a returned segment resells. Deliberately flat and not time-based: the seat " +
      "was sold again, so the railway lost nothing but the cost of handling it. Either the " +
      "passenger gets their fare back less this charge, or — if nobody buys the seat — they " +
      "get nothing. That is the whole bargain, and making it vary by time would blur it.",
    type: SETTING_TYPES.INTEGER,
    default: 10,
    min: 0,
    max: 100,
  },
  {
    key: "refund.demand_charge_min",
    group: "Refunds",
    label: "Minimum demand-return charge (taka)",
    description: "A floor under the processing charge. Zero means no floor.",
    type: SETTING_TYPES.INTEGER,
    default: 0,
    min: 0,
    max: 100000,
  },
  {
    key: "refund.demand_charge_max",
    group: "Refunds",
    label: "Maximum demand-return charge (taka)",
    description: "A cap on the processing charge. Zero means no cap.",
    type: SETTING_TYPES.INTEGER,
    default: 0,
    min: 0,
    max: 100000,
  },
  {
    key: "refund.sale_open_hours_before",
    group: "Refunds",
    label: "Returned seats go back on sale this long before departure",
    description:
      "A seat returned later than this is too close to departure to be worth re-listing, " +
      "so a demand-based return is refused rather than accepted and left to pay nothing.",
    type: SETTING_TYPES.INTEGER,
    default: 1,
    min: 0,
    max: 168,
  },
  {
    key: "wallet.min_topup",
    group: "Booking",
    label: "Minimum top-up",
    description: "The smallest amount that can be added to a wallet in one go.",
    type: SETTING_TYPES.INTEGER,
    default: 100,
    min: 1,
    max: 100000,
  },
  {
    key: "jobs.max_attempts",
    group: "Background jobs",
    label: "Attempts before a job is marked failed",
    description:
      "A job that fails is tried again, waiting longer each time. After this many attempts it " +
      "stops and waits for a person on the Background Jobs screen. Changes apply to jobs " +
      "queued from now on.",
    type: SETTING_TYPES.INTEGER,
    default: 5,
    min: 1,
    max: 20,
  },
  {
    key: "jobs.retry_base_seconds",
    group: "Background jobs",
    label: "First retry delay (seconds)",
    description:
      "How long a failed job waits before its second attempt. Each later attempt waits twice " +
      "as long as the one before, up to half an hour.",
    type: SETTING_TYPES.INTEGER,
    default: 30,
    min: 5,
    max: 3600,
  },
  {
    key: "jobs.inline_wait_seconds",
    group: "Background jobs",
    label: "How long a cancellation waits for its refunds (seconds)",
    description:
      "Cancelling a departure or a coach queues its refunds and waits this long for them, so " +
      "an ordinary cancellation still reports what it refunded. A bigger one answers " +
      "\"in progress\" and carries on in the background. 0 never waits.",
    type: SETTING_TYPES.INTEGER,
    default: 10,
    min: 0,
    max: 60,
  },
  {
    key: "jobs.keep_days",
    group: "Background jobs",
    label: "Days finished jobs are kept",
    description:
      "Jobs that succeeded are deleted after this many days. Failed jobs are kept until " +
      "somebody deals with them, however old.",
    type: SETTING_TYPES.INTEGER,
    default: 30,
    min: 1,
    max: 365,
  },
  {
    key: "trip.keep_unsold_seats_days",
    group: "Departures",
    label: "Days a departed train's unsold seats are kept",
    description:
      "Once a departure is this many days in the past, the seats nobody bought are deleted to keep the " +
      "database small — every seat is a row, and these are most of them. Seats with a ticket or a return, " +
      "and every booking, ticket, payment, refund and wallet record, are kept for good.",
    type: SETTING_TYPES.INTEGER,
    default: 90,
    min: 30,
    max: 3650,
  },
  {
    key: "notifications.keep_days",
    group: "Notifications",
    label: "Days notifications are kept",
    description:
      "Notifications older than this are deleted from everyone's inbox, read or not. The emails " +
      "about the same events are unaffected, and so is everything a notification pointed to.",
    type: SETTING_TYPES.INTEGER,
    default: 90,
    min: 7,
    max: 730,
  },
  {
    key: "subscription.reminder_days",
    group: "Subscriptions",
    label: "Days before the end to remind a subscriber",
    description:
      "A subscriber is told once, this many days before their subscription's last day, that it is about " +
      "to end. Set to 0 to send no reminder.",
    type: SETTING_TYPES.INTEGER,
    default: 3,
    min: 0,
    max: 60,
  },
  {
    key: "subscription.app_token_hours",
    group: "Subscriptions",
    label: "App sign-in lasts (hours)",
    description:
      "After a subscriber's app checks in with the right password, it gets a token to use instead of the " +
      "password for this many hours. Then it signs in with the password again. A new password, a " +
      "restriction, or the device being removed or blocked ends it sooner. 168 hours is a week.",
    type: SETTING_TYPES.INTEGER,
    default: 168,
    min: 1,
    max: 8760,
  },

  // App usage: what subscribers' apps send about how they are used (POST /subscriptions/usage).
  // The app reads all but the last four from the check's answer, so a change reaches it at its next check
  // or upload; subscribers do nothing.
  {
    key: "usage.recording",
    group: "App usage",
    label: "Record app usage for",
    description:
      "Whose apps record what they do and send it here, to be seen on Subscriptions → Usage. Only accounts " +
      "with a subscription running (or ended in the last few days, below) are ever recorded. Subscribers do " +
      "nothing: their app is told at its next check. Off, an app deletes what it has not sent yet.",
    type: SETTING_TYPES.STRING,
    options: [
      { value: "off", label: "Nobody" },
      { value: "chosen", label: "Only the accounts picked on the Usage tab" },
      { value: "everyone", label: "Every subscriber" },
    ],
    default: "off",
  },
  {
    key: "usage.flush_seconds",
    group: "App usage",
    label: "Seconds an app waits before sending",
    description: "The longest an event waits on the device before the app tries to send it.",
    type: SETTING_TYPES.INTEGER,
    default: 60,
    min: 10,
    max: 3600,
  },
  {
    key: "usage.max_batch",
    group: "App usage",
    label: "Most events in one upload",
    description: "An app sends at most this many events at a time.",
    type: SETTING_TYPES.INTEGER,
    default: 200,
    min: 1,
    max: 500,
  },
  {
    key: "usage.max_bytes",
    group: "App usage",
    label: "Largest upload (bytes)",
    description:
      "The most an upload may hold, unzipped. A bigger one is refused, and the app sends it again in halves. " +
      "262144 is 256 KB.",
    type: SETTING_TYPES.INTEGER,
    default: 262144,
    min: 16384,
    max: 1048576,
  },
  {
    key: "usage.gzip",
    group: "App usage",
    label: "Apps may zip uploads",
    description: "Lets an app send large uploads zipped (gzip), which saves the subscriber's data.",
    type: SETTING_TYPES.BOOLEAN,
    default: false,
  },
  {
    key: "usage.scan_rows",
    group: "App usage",
    label: "Record every row of a scan",
    description:
      "Off, an app sends only each scan's totals. On, it also sends every row a scan searched — by far the " +
      "most of what is sent, and of the space it takes.",
    type: SETTING_TYPES.BOOLEAN,
    default: false,
  },
  {
    key: "usage.keep_days",
    group: "App usage",
    label: "Keep each app event for (days)",
    description:
      "After this many days an event is deleted; each day's counts and the booking runs are kept. An app's " +
      "event older than this when it arrives is not taken.",
    type: SETTING_TYPES.INTEGER,
    default: 30,
    min: 7,
    max: 365,
  },
  {
    key: "usage.keep_run_days",
    group: "App usage",
    label: "Keep each booking run for (days)",
    description: "How long the summary of each booking run made in an app is kept. 730 days is two years.",
    type: SETTING_TYPES.INTEGER,
    default: 730,
    min: 30,
    max: 3650,
  },
  {
    key: "usage.grace_days",
    group: "App usage",
    label: "Keep taking an app's usage after its subscription ends (days)",
    description:
      "So an app can send what it recorded just before the end. After this many days its uploads are turned " +
      "away and the app deletes what it still holds.",
    type: SETTING_TYPES.INTEGER,
    default: 7,
    min: 0,
    max: 90,
  },
  {
    key: "usage.uploads_per_minute",
    group: "App usage",
    label: "Uploads a minute from one device",
    description: "More than this and the device is asked to wait. An app normally sends one a minute at most.",
    type: SETTING_TYPES.INTEGER,
    default: 60,
    min: 1,
    max: 600,
  },

  // Seat Allocation for everyone, without signing in (/seat-allocation).
  {
    key: "allocation.public_enabled",
    group: "Public seat allocation",
    label: "Show Seat Allocation to everyone",
    description:
      "Lets anyone see Seat Allocation at /seat-allocation without signing in, and adds a button for it to the " +
      "sign-in page. While on, every signed-in user can see it in the app too. Switching the Seat Allocation " +
      "tab off for everyone (Settings → Features) turns this off as well.",
    type: SETTING_TYPES.BOOLEAN,
    default: false,
  },
  {
    key: "allocation.public_free_searches",
    group: "Public seat allocation",
    label: "Free searches a day before asking to sign in",
    description:
      "How many different searches (from, to, train, class) a visitor who has not signed in may make in a day, " +
      "counted per browser. Then the results give way to an invitation to sign in or create a free account. " +
      "0 asks at once.",
    type: SETTING_TYPES.INTEGER,
    default: 5,
    min: 0,
    max: 1000,
  },
  {
    key: "allocation.public_searches_per_ip_day",
    group: "Public seat allocation",
    label: "Free searches a day from one internet address",
    description:
      "The same, counted per internet address across every browser behind it — so clearing a browser does not " +
      "start the count again. Mobile networks put many people behind one address, so keep this well above the " +
      "per-browser number.",
    type: SETTING_TYPES.INTEGER,
    default: 200,
    min: 0,
    max: 100000,
  },
  {
    key: "allocation.public_requests_per_minute",
    group: "Public seat allocation",
    label: "Requests a minute from one internet address",
    description: "More than this in a minute, and the address is asked to wait. Signed-in visitors are limited the same way.",
    type: SETTING_TYPES.INTEGER,
    default: 60,
    min: 1,
    max: 10000,
  },
  {
    key: "allocation.public_requests_per_day",
    group: "Public seat allocation",
    label: "Requests a day from one internet address",
    description: "More than this in a day, and the address is turned away until the next day (Dhaka time).",
    type: SETTING_TYPES.INTEGER,
    default: 3000,
    min: 1,
    max: 1000000,
  },
  {
    key: "allocation.public_requests_per_second",
    group: "Public seat allocation",
    label: "Requests a second for the whole public page",
    description:
      "A ceiling for every visitor together, so a flood from many addresses cannot take the server down. Past " +
      "it, visitors are asked to wait a moment.",
    type: SETTING_TYPES.INTEGER,
    default: 30,
    min: 1,
    max: 10000,
  },
  {
    key: "allocation.public_visit_days",
    group: "Public seat allocation",
    label: "Keep each seat allocation request for (days)",
    description:
      "Each request for the seat allocation is recorded — on the public page and the searches made in the app: " +
      "time, internet address, rough location, browser, who if signed in, what was searched. After this many " +
      "days the records are deleted and only each day's totals are kept.",
    type: SETTING_TYPES.INTEGER,
    default: 90,
    min: 7,
    max: 730,
  },
]);

const DEFINITIONS_BY_KEY = Object.freeze(
  Object.fromEntries(SETTING_DEFINITIONS.map((d) => [d.key, d]))
);

function getDefinition(key) {
  return DEFINITIONS_BY_KEY[key] || null;
}

/**
 * Coerce and validate a raw value against its declaration. Returns the typed
 * value, or throws a message suitable for showing the user.
 */
/**
 * Refund slabs, checked the way an administrator would get them wrong.
 *
 * Returns the parsed value or throws a message meant to be read in the settings
 * screen, not in a log.
 */
function validateSlabs(raw, label) {
  const value = typeof raw === "string" ? JSON.parse(raw) : raw;

  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${label} must be a list of at least one slab`);
  }

  const slabs = value.map((slab, i) => {
    const hoursBefore = Number(slab?.hoursBefore);
    const deductionPercent = Number(slab?.deductionPercent);

    if (!Number.isFinite(hoursBefore) || hoursBefore < 0) {
      throw new Error(`Slab ${i + 1}: hoursBefore must be zero or more`);
    }
    if (!Number.isFinite(deductionPercent) || deductionPercent < 0 || deductionPercent > 100) {
      throw new Error(`Slab ${i + 1}: deductionPercent must be between 0 and 100`);
    }
    return { hoursBefore, deductionPercent };
  });

  const hours = slabs.map((s) => s.hoursBefore);
  if (new Set(hours).size !== hours.length) {
    throw new Error(`${label} has two slabs starting at the same hour`);
  }

  // A deduction that falls as departure nears would let someone return a ticket
  // more cheaply the later they left it, which is backwards.
  const ordered = [...slabs].sort((a, b) => b.hoursBefore - a.hoursBefore);
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i].deductionPercent < ordered[i - 1].deductionPercent) {
      throw new Error(
        `${label}: the deduction must not fall as departure approaches ` +
          `(${ordered[i - 1].hoursBefore}h keeps ${ordered[i - 1].deductionPercent}%, ` +
          `but ${ordered[i].hoursBefore}h keeps only ${ordered[i].deductionPercent}%)`
      );
    }
  }

  return ordered;
}

function coerceValue(definition, rawValue) {
  const { type, min, max, label } = definition;

  if (rawValue === null || rawValue === undefined || rawValue === "") {
    throw new Error(`${label} is required`);
  }

  if (type === SETTING_TYPES.JSON) {
    try {
      return definition.validate ? definition.validate(rawValue, label) : JSON.parse(rawValue);
    } catch (err) {
      throw new Error(err instanceof SyntaxError ? `${label} is not valid JSON` : err.message);
    }
  }

  if (type === SETTING_TYPES.BOOLEAN) {
    if (typeof rawValue === "boolean") return rawValue;
    if (rawValue === "true") return true;
    if (rawValue === "false") return false;
    throw new Error(`${label} must be true or false`);
  }

  if (type === SETTING_TYPES.INTEGER || type === SETTING_TYPES.DECIMAL) {
    const num = Number(rawValue);
    if (!Number.isFinite(num)) throw new Error(`${label} must be a number`);
    if (type === SETTING_TYPES.INTEGER && !Number.isInteger(num)) {
      throw new Error(`${label} must be a whole number`);
    }
    if (min !== undefined && num < min) throw new Error(`${label} must be at least ${min}`);
    if (max !== undefined && num > max) throw new Error(`${label} must be at most ${max}`);
    return num;
  }

  // A choice from a fixed list: the settings screen shows it as one.
  if (definition.options && !definition.options.some((o) => o.value === String(rawValue))) {
    throw new Error(`${label} must be one of: ${definition.options.map((o) => o.value).join(", ")}`);
  }
  return String(rawValue);
}

module.exports = {
  SETTING_TYPES,
  SETTING_SCOPES,
  SETTING_DEFINITIONS,
  getDefinition,
  coerceValue,
};
