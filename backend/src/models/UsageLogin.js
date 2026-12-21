const { DataTypes, Model } = require("sequelize");
const sequelize = require("../config/database");

/**
 * One sign-in from the tool — a call to POST /subscriptions/check — and how
 * it was answered (utils/usageLogins OUTCOME). Recorded whoever made it and
 * whatever the recording setting: it is the server's own traffic.
 *
 * `userId` is null when the email matched no account; then `email` keeps what
 * was typed, for staff to tell a typo from someone trying addresses. The
 * password is never kept. Deleted after `usage.keep_days`; the day counts in
 * usage_login_days stay.
 */
class UsageLogin extends Model {}

UsageLogin.init(
  {
    id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
    at: { type: DataTypes.DATE(3), allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: true },
    email: { type: DataTypes.STRING(254), allowNull: true },
    /** "password" or "token" — the app's saved sign-in. */
    via: { type: DataTypes.STRING(10), allowNull: false },
    platform: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "" },
    deviceId: { type: DataTypes.STRING(128), allowNull: false, defaultValue: "" },
    appVersion: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "" },
    outcome: { type: DataTypes.STRING(20), allowNull: false },
    /** Why a signed-in account was not let in: the device's or the version's reason. */
    detail: { type: DataTypes.STRING(32), allowNull: false, defaultValue: "" },
  },
  { sequelize, modelName: "UsageLogin", tableName: "usage_logins", timestamps: false }
);

module.exports = UsageLogin;
