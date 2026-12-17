"use strict";

/**
 * Sign-ins from the tool: every call to POST /subscriptions/check, counted as
 * the server answers it — let in or not, and why — whoever made it and
 * whatever the recording setting. The Usage tab shows them beside what the
 * apps send.
 *
 *   usage_logins      one row per attempt: when, which account (none when the
 *                     email matched no account — then the email typed is
 *                     kept), password or saved sign-in, the device and app
 *                     version it named, and the outcome. Deleted with the
 *                     events, after the days set in Settings.
 *   usage_login_days  a count per day, account, device, app version, way in,
 *                     outcome and detail. Kept for good: it is small.
 *                     `user_id` 0 is no account; there is no key to users, so
 *                     a count outlives the account it was for.
 *
 * Only new tables, so undoing it drops them and nothing else.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("usage_logins", {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true },
      at: { type: Sequelize.DATE(3), allowNull: false },
      user_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: "users", key: "id" },
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
      email: { type: Sequelize.STRING(254), allowNull: true },
      via: { type: Sequelize.STRING(10), allowNull: false },
      platform: { type: Sequelize.STRING(40), allowNull: false, defaultValue: "" },
      device_id: { type: Sequelize.STRING(128), allowNull: false, defaultValue: "" },
      app_version: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "" },
      outcome: { type: Sequelize.STRING(20), allowNull: false },
      detail: { type: Sequelize.STRING(32), allowNull: false, defaultValue: "" },
    });
    await queryInterface.addIndex("usage_logins", ["at"], { name: "usage_logins_at" });
    await queryInterface.addIndex("usage_logins", ["user_id", "at"], { name: "usage_logins_user_at" });
    await queryInterface.addIndex("usage_logins", ["outcome", "at"], { name: "usage_logins_outcome_at" });

    await queryInterface.createTable("usage_login_days", {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true },
      day: { type: Sequelize.DATEONLY, allowNull: false },
      user_id: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      platform: { type: Sequelize.STRING(40), allowNull: false, defaultValue: "" },
      device_id: { type: Sequelize.STRING(128), allowNull: false, defaultValue: "" },
      app_version: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "" },
      via: { type: Sequelize.STRING(10), allowNull: false },
      outcome: { type: Sequelize.STRING(20), allowNull: false },
      detail: { type: Sequelize.STRING(32), allowNull: false, defaultValue: "" },
      attempts: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex(
      "usage_login_days",
      ["day", "user_id", "platform", "device_id", "app_version", "via", "outcome", "detail"],
      { name: "usage_login_days_one_per_key", unique: true }
    );
    await queryInterface.addIndex("usage_login_days", ["user_id", "day"], { name: "usage_login_days_user_day" });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("usage_login_days");
    await queryInterface.dropTable("usage_logins");
  },
};
