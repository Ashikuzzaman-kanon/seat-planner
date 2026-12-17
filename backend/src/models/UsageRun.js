const { DataTypes, Model } = require("sequelize");
const sequelize = require("../config/database");

/**
 * One booking run in a subscriber's app, put together from its events:
 * run.start (the journey and how it was set up), run.end (how it ended, and
 * how long each step took) and purchase.done (the ticket bought). Whichever
 * arrives first makes the row; the others fill it in.
 *
 * Kept long after the events themselves (`usage.keep_run_days`), so how runs
 * went can be looked back on. `detail` keeps the rest of what the app sent
 * about the run: its settings, timings, phases and last message.
 */
class UsageRun extends Model {}

UsageRun.init(
  {
    id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    deviceId: { type: DataTypes.STRING(128), allowNull: false },
    platform: { type: DataTypes.STRING(40), allowNull: false },
    runId: { type: DataTypes.STRING(40), allowNull: false },
    appVersion: { type: DataTypes.STRING(20), allowNull: true },
    win: { type: DataTypes.INTEGER, allowNull: true },
    acct: { type: DataTypes.STRING(8), allowNull: true },
    fromStation: { type: DataTypes.STRING(60), allowNull: true },
    toStation: { type: DataTypes.STRING(60), allowNull: true },
    journeyDate: { type: DataTypes.DATEONLY, allowNull: true },
    train: { type: DataTypes.STRING(20), allowNull: true },
    classCode: { type: DataTypes.STRING(20), allowNull: true },
    seatsWanted: { type: DataTypes.INTEGER, allowNull: true },
    method: { type: DataTypes.STRING(10), allowNull: true },
    armed: { type: DataTypes.BOOLEAN, allowNull: true },
    bookAt: { type: DataTypes.STRING(8), allowNull: true },
    startedAt: { type: DataTypes.DATE(3), allowNull: true },
    endedAt: { type: DataTypes.DATE(3), allowNull: true },
    /** otp (reached the OTP step: success), held, failed, stopped or abandoned. */
    outcome: { type: DataTypes.STRING(20), allowNull: true },
    reason: { type: DataTypes.STRING(30), allowNull: true },
    phase: { type: DataTypes.STRING(20), allowNull: true },
    held: { type: DataTypes.INTEGER, allowNull: true },
    need: { type: DataTypes.INTEGER, allowNull: true },
    attempts: { type: DataTypes.INTEGER, allowNull: true },
    totalMs: { type: DataTypes.INTEGER, allowNull: true },
    /** BOOK NOW to seats held. */
    bookMs: { type: DataTypes.INTEGER, allowNull: true },
    /** BOOK NOW clicked minus the opening time: negative is before it. */
    afterOpenMs: { type: DataTypes.INTEGER, allowNull: true },
    toOtpMs: { type: DataTypes.INTEGER, allowNull: true },
    purchasedAt: { type: DataTypes.DATE(3), allowNull: true },
    fare: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
    detail: { type: DataTypes.JSON, allowNull: true },
  },
  {
    sequelize,
    modelName: "UsageRun",
    tableName: "usage_runs",
    indexes: [{ unique: true, fields: ["user_id", "platform", "device_id", "run_id"], name: "usage_runs_one_per_run" }],
  }
);

UsageRun.associate = ({ User }) => {
  UsageRun.belongsTo(User, { foreignKey: "userId", as: "user" });
};

module.exports = UsageRun;
