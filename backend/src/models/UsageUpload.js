const { DataTypes, Model } = require("sequelize");
const sequelize = require("../config/database");

/**
 * One upload of app usage from a signed-in app: when it came, what was in it,
 * what was kept, and — when it was turned away — the answer the app got
 * (`status`, `code`) and the reason only staff see.
 *
 * Uploads are not written to the audit log one by one: an app sends one a
 * minute while in use. Refusals are, as well as here. Deleted with the events.
 */
class UsageUpload extends Model {}

UsageUpload.init(
  {
    id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
    batchId: { type: DataTypes.STRING(36), allowNull: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    deviceId: { type: DataTypes.STRING(128), allowNull: false },
    platform: { type: DataTypes.STRING(40), allowNull: false },
    installId: { type: DataTypes.STRING(36), allowNull: true },
    appVersion: { type: DataTypes.STRING(20), allowNull: true },
    receivedAt: { type: DataTypes.DATE(3), allowNull: false },
    sentAt: { type: DataTypes.DATE(3), allowNull: true },
    /** How far the device's clock was behind ours when it sent: received − sent, in ms. */
    skewMs: { type: DataTypes.BIGINT, allowNull: true },
    /** The device's offset from UTC, in minutes (Bangladesh 360). */
    tz: { type: DataTypes.INTEGER, allowNull: true },
    status: { type: DataTypes.INTEGER, allowNull: false },
    code: { type: DataTypes.STRING(30), allowNull: true },
    reason: { type: DataTypes.STRING(40), allowNull: true },
    events: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    accepted: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    duplicates: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    rejected: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    /** Events the app says it threw away since its last accepted upload. */
    dropped: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    bytes: { type: DataTypes.INTEGER, allowNull: true },
    /** The app's own words about where it runs: os, model, engine. */
    client: { type: DataTypes.JSON, allowNull: true },
  },
  { sequelize, modelName: "UsageUpload", tableName: "usage_uploads", timestamps: false }
);

module.exports = UsageUpload;
