const { DataTypes, Model } = require("sequelize");
const sequelize = require("../config/database");

/**
 * One thing a subscriber's app did, as it sent it (services/usageService).
 *
 * `eventId` is the app's own id for the event, so a batch sent twice stores it
 * once. Three times are kept: the device's (`atDevice`), when it reached us
 * (`receivedAt`), and `at`, the device's time put right by how far the
 * device's clock was off when it sent the batch — the one everything is
 * counted by. The journey, run, scan and outcome are lifted out of `data` so
 * the Usage tab can filter on them; `data` is kept as sent.
 *
 * Deleted after the days set in Settings (`usage.keep_days`).
 */
class UsageEvent extends Model {}

UsageEvent.init(
  {
    id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
    eventId: { type: DataTypes.STRING(36), allowNull: false, unique: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    deviceId: { type: DataTypes.STRING(128), allowNull: false },
    platform: { type: DataTypes.STRING(40), allowNull: false },
    installId: { type: DataTypes.STRING(36), allowNull: false },
    type: { type: DataTypes.STRING(40), allowNull: false },
    appVersion: { type: DataTypes.STRING(20), allowNull: true },
    build: { type: DataTypes.INTEGER, allowNull: true },
    line: { type: DataTypes.STRING(12), allowNull: true },
    session: { type: DataTypes.STRING(64), allowNull: true },
    win: { type: DataTypes.INTEGER, allowNull: true },
    /** The railway login in that window: the last three digits of its mobile, "…123". */
    acct: { type: DataTypes.STRING(8), allowNull: true },
    seq: { type: DataTypes.BIGINT, allowNull: true },
    atDevice: { type: DataTypes.DATE(3), allowNull: false },
    receivedAt: { type: DataTypes.DATE(3), allowNull: false },
    at: { type: DataTypes.DATE(3), allowNull: false },
    runId: { type: DataTypes.STRING(40), allowNull: true },
    scanId: { type: DataTypes.STRING(36), allowNull: true },
    outcome: { type: DataTypes.STRING(20), allowNull: true },
    fromStation: { type: DataTypes.STRING(60), allowNull: true },
    toStation: { type: DataTypes.STRING(60), allowNull: true },
    journeyDate: { type: DataTypes.DATEONLY, allowNull: true },
    train: { type: DataTypes.STRING(20), allowNull: true },
    classCode: { type: DataTypes.STRING(20), allowNull: true },
    data: { type: DataTypes.JSON, allowNull: true },
  },
  { sequelize, modelName: "UsageEvent", tableName: "usage_events", timestamps: false }
);

UsageEvent.associate = ({ User }) => {
  UsageEvent.belongsTo(User, { foreignKey: "userId", as: "user" });
};

module.exports = UsageEvent;
