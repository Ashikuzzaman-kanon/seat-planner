"use strict";

/**
 * App usage: what a subscriber's app does, sent in batches to
 * POST /subscriptions/usage (the app team's contract, schema 1).
 *
 *   usage_events    one row per event, as sent, with the fields the Usage tab
 *                   filters on lifted out of `data`. `event_id` is the app's
 *                   own id for it, unique, so a resent event is stored once.
 *                   Deleted after the days set in Settings.
 *   usage_runs      one row per booking run, put together from its
 *                   run.start, run.end and purchase.done. Kept much longer.
 *   usage_days      a count per day, account, device, app version, event type
 *                   and detail (a run's outcome, an error's code…), plus the
 *                   call totals of api.tally. Kept for good: it is small.
 *   usage_uploads   one row per upload: what came, what was kept, what was
 *                   refused and why. Deleted with the events.
 *   usage_accounts  the accounts chosen to be recorded, when Settings says
 *                   only chosen accounts are.
 *
 * Only new tables: nothing that exists changes, so undoing it drops them and
 * nothing else.
 */
const DEVICE = (Sequelize) => ({
  user_id: {
    type: Sequelize.INTEGER,
    allowNull: false,
    references: { model: "users", key: "id" },
    onDelete: "CASCADE",
    onUpdate: "CASCADE",
  },
  device_id: { type: Sequelize.STRING(128), allowNull: false },
  platform: { type: Sequelize.STRING(40), allowNull: false },
});

const JOURNEY = (Sequelize) => ({
  from_station: { type: Sequelize.STRING(60), allowNull: true },
  to_station: { type: Sequelize.STRING(60), allowNull: true },
  journey_date: { type: Sequelize.DATEONLY, allowNull: true },
  train: { type: Sequelize.STRING(20), allowNull: true },
  class_code: { type: Sequelize.STRING(20), allowNull: true },
});

const TALLY = (Sequelize) =>
  Object.fromEntries(
    [
      "railway_search",
      "railway_seat_map",
      "railway_page",
      "railway_other",
      "backend_check",
      "backend_seat_plan",
      "backend_usage",
      "call_errors",
      "calls_throttled",
    ].map((name) => [name, { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 }])
  );

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("usage_events", {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true },
      event_id: { type: Sequelize.STRING(36), allowNull: false, unique: true },
      ...DEVICE(Sequelize),
      install_id: { type: Sequelize.STRING(36), allowNull: false },
      type: { type: Sequelize.STRING(40), allowNull: false },
      app_version: { type: Sequelize.STRING(20), allowNull: true },
      build: { type: Sequelize.INTEGER, allowNull: true },
      line: { type: Sequelize.STRING(12), allowNull: true },
      session: { type: Sequelize.STRING(64), allowNull: true },
      win: { type: Sequelize.INTEGER, allowNull: true },
      acct: { type: Sequelize.STRING(8), allowNull: true },
      seq: { type: Sequelize.BIGINT, allowNull: true },
      at_device: { type: Sequelize.DATE(3), allowNull: false },
      received_at: { type: Sequelize.DATE(3), allowNull: false },
      at: { type: Sequelize.DATE(3), allowNull: false },
      run_id: { type: Sequelize.STRING(40), allowNull: true },
      scan_id: { type: Sequelize.STRING(36), allowNull: true },
      outcome: { type: Sequelize.STRING(20), allowNull: true },
      ...JOURNEY(Sequelize),
      data: { type: Sequelize.JSON, allowNull: true },
    });
    await queryInterface.addIndex("usage_events", ["at"], { name: "usage_events_by_time" });
    await queryInterface.addIndex("usage_events", ["user_id", "at"], { name: "usage_events_by_account" });
    await queryInterface.addIndex("usage_events", ["type", "at"], { name: "usage_events_by_type" });
    await queryInterface.addIndex("usage_events", ["run_id"], { name: "usage_events_by_run" });

    await queryInterface.createTable("usage_runs", {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true },
      ...DEVICE(Sequelize),
      run_id: { type: Sequelize.STRING(40), allowNull: false },
      app_version: { type: Sequelize.STRING(20), allowNull: true },
      win: { type: Sequelize.INTEGER, allowNull: true },
      acct: { type: Sequelize.STRING(8), allowNull: true },
      ...JOURNEY(Sequelize),
      seats_wanted: { type: Sequelize.INTEGER, allowNull: true },
      method: { type: Sequelize.STRING(10), allowNull: true },
      armed: { type: Sequelize.BOOLEAN, allowNull: true },
      book_at: { type: Sequelize.STRING(8), allowNull: true },
      started_at: { type: Sequelize.DATE(3), allowNull: true },
      ended_at: { type: Sequelize.DATE(3), allowNull: true },
      outcome: { type: Sequelize.STRING(20), allowNull: true },
      reason: { type: Sequelize.STRING(30), allowNull: true },
      phase: { type: Sequelize.STRING(20), allowNull: true },
      held: { type: Sequelize.INTEGER, allowNull: true },
      need: { type: Sequelize.INTEGER, allowNull: true },
      attempts: { type: Sequelize.INTEGER, allowNull: true },
      total_ms: { type: Sequelize.INTEGER, allowNull: true },
      book_ms: { type: Sequelize.INTEGER, allowNull: true },
      after_open_ms: { type: Sequelize.INTEGER, allowNull: true },
      to_otp_ms: { type: Sequelize.INTEGER, allowNull: true },
      purchased_at: { type: Sequelize.DATE(3), allowNull: true },
      fare: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
      detail: { type: Sequelize.JSON, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("usage_runs", ["user_id", "platform", "device_id", "run_id"], {
      name: "usage_runs_one_per_run",
      unique: true,
    });
    await queryInterface.addIndex("usage_runs", ["started_at"], { name: "usage_runs_by_start" });
    await queryInterface.addIndex("usage_runs", ["updated_at"], { name: "usage_runs_by_change" });

    await queryInterface.createTable("usage_days", {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true },
      day: { type: Sequelize.DATEONLY, allowNull: false },
      ...DEVICE(Sequelize),
      app_version: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "" },
      type: { type: Sequelize.STRING(40), allowNull: false },
      detail: { type: Sequelize.STRING(60), allowNull: false, defaultValue: "" },
      events: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ...TALLY(Sequelize),
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("usage_days", ["day", "user_id", "platform", "device_id", "app_version", "type", "detail"], {
      name: "usage_days_one_per_key",
      unique: true,
    });
    await queryInterface.addIndex("usage_days", ["type", "day"], { name: "usage_days_by_type" });

    await queryInterface.createTable("usage_uploads", {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true },
      batch_id: { type: Sequelize.STRING(36), allowNull: true },
      ...DEVICE(Sequelize),
      install_id: { type: Sequelize.STRING(36), allowNull: true },
      app_version: { type: Sequelize.STRING(20), allowNull: true },
      received_at: { type: Sequelize.DATE(3), allowNull: false },
      sent_at: { type: Sequelize.DATE(3), allowNull: true },
      skew_ms: { type: Sequelize.BIGINT, allowNull: true },
      tz: { type: Sequelize.INTEGER, allowNull: true },
      status: { type: Sequelize.INTEGER, allowNull: false },
      code: { type: Sequelize.STRING(30), allowNull: true },
      reason: { type: Sequelize.STRING(40), allowNull: true },
      events: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      accepted: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      duplicates: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      rejected: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      dropped: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      bytes: { type: Sequelize.INTEGER, allowNull: true },
      client: { type: Sequelize.JSON, allowNull: true },
    });
    await queryInterface.addIndex("usage_uploads", ["received_at"], { name: "usage_uploads_by_time" });
    await queryInterface.addIndex("usage_uploads", ["user_id", "received_at"], { name: "usage_uploads_by_account" });

    await queryInterface.createTable("usage_accounts", {
      user_id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        references: { model: "users", key: "id" },
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
      added_by_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: "users", key: "id" },
        onDelete: "SET NULL",
        onUpdate: "CASCADE",
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("usage_accounts");
    await queryInterface.dropTable("usage_uploads");
    await queryInterface.dropTable("usage_days");
    await queryInterface.dropTable("usage_runs");
    await queryInterface.dropTable("usage_events");
  },
};
