const { DataTypes, Model } = require("sequelize");
const sequelize = require("../config/database");

/**
 * A day's count of one kind of app event, for one account, device and app
 * version — kept for good, after the events themselves are deleted.
 *
 * `detail` splits a type where how it went matters: a run's or scan's outcome,
 * an error's source and code, where a seat plan or seat map came from and
 * whether it was found. The call totals are api.tally's, summed — the only
 * place calls are counted, so nothing is counted twice.
 *
 * Added to as events arrive (services/usageService), never rebuilt.
 */
class UsageDay extends Model {}

// A new object each time: Sequelize writes the column name into the one it is given.
const count = () => ({ type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 });

UsageDay.init(
  {
    id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
    /** The day in Dhaka. */
    day: { type: DataTypes.DATEONLY, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    deviceId: { type: DataTypes.STRING(128), allowNull: false },
    platform: { type: DataTypes.STRING(40), allowNull: false },
    appVersion: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "" },
    type: { type: DataTypes.STRING(40), allowNull: false },
    detail: { type: DataTypes.STRING(60), allowNull: false, defaultValue: "" },
    events: count(),
    railwaySearch: count(),
    railwaySeatMap: count(),
    railwayPage: count(),
    railwayOther: count(),
    backendCheck: count(),
    backendSeatPlan: count(),
    backendUsage: count(),
    callErrors: count(),
    callsThrottled: count(),
  },
  { sequelize, modelName: "UsageDay", tableName: "usage_days" }
);

module.exports = UsageDay;
