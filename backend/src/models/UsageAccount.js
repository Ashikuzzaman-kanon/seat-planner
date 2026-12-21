const { DataTypes, Model } = require("sequelize");
const sequelize = require("../config/database");

/**
 * An account chosen to have its app usage recorded — used only while the
 * setting `usage.recording` is "chosen" (only the accounts picked).
 */
class UsageAccount extends Model {}

UsageAccount.init(
  {
    userId: { type: DataTypes.INTEGER, primaryKey: true },
    addedById: { type: DataTypes.INTEGER, allowNull: true },
  },
  { sequelize, modelName: "UsageAccount", tableName: "usage_accounts" }
);

UsageAccount.associate = ({ User }) => {
  UsageAccount.belongsTo(User, { foreignKey: "userId", as: "user" });
  UsageAccount.belongsTo(User, { foreignKey: "addedById", as: "addedBy" });
};

module.exports = UsageAccount;
