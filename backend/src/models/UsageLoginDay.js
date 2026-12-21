const { DataTypes, Model } = require("sequelize");
const sequelize = require("../config/database");

/**
 * A day's count of sign-ins from the tool, for one account, device, app
 * version, way in and outcome — kept for good, after each attempt is deleted.
 * `userId` 0 is an email that matched no account. Added to as attempts come
 * (services/usageLoginService), never rebuilt.
 */
class UsageLoginDay extends Model {}

UsageLoginDay.init(
  {
    id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
    /** The day in Dhaka. */
    day: { type: DataTypes.DATEONLY, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    platform: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "" },
    deviceId: { type: DataTypes.STRING(128), allowNull: false, defaultValue: "" },
    appVersion: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "" },
    via: { type: DataTypes.STRING(10), allowNull: false },
    outcome: { type: DataTypes.STRING(20), allowNull: false },
    detail: { type: DataTypes.STRING(32), allowNull: false, defaultValue: "" },
    attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  },
  { sequelize, modelName: "UsageLoginDay", tableName: "usage_login_days" }
);

module.exports = UsageLoginDay;
