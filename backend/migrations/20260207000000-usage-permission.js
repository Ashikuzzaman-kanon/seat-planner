"use strict";

/**
 * The permission to see app usage on the Subscriptions page's Usage tab —
 * "subscription:usage", which shows each account's and device's activity with
 * names — granted to the admin role where there is one (the super admin
 * holds every permission already). Nothing else changes.
 */
const PERMISSION = {
  key: "subscription:usage",
  group_name: "Subscriptions",
  label: "See app usage",
  description:
    "See how subscribers use their apps, on the Usage tab: booking runs and how they ended, scans, seat plans " +
    "and seat maps, errors, app versions, uploads turned away, and each account's and device's own activity, " +
    "with names.",
};

module.exports = {
  async up(queryInterface) {
    const now = new Date();
    await queryInterface.bulkInsert("permissions", [{ ...PERMISSION, created_at: now, updated_at: now }], {
      ignoreDuplicates: true,
    });
    const [[permission]] = await queryInterface.sequelize.query("SELECT id FROM permissions WHERE `key` = ?", {
      replacements: [PERMISSION.key],
    });
    const [[admin]] = await queryInterface.sequelize.query("SELECT id FROM roles WHERE name = 'admin'");
    if (permission && admin) {
      await queryInterface.bulkInsert(
        "role_permissions",
        [{ role_id: admin.id, permission_id: permission.id, created_at: now, updated_at: now }],
        { ignoreDuplicates: true }
      );
    }
  },

  async down(queryInterface) {
    const [[permission]] = await queryInterface.sequelize.query("SELECT id FROM permissions WHERE `key` = ?", {
      replacements: [PERMISSION.key],
    });
    if (permission) {
      await queryInterface.sequelize.query("DELETE FROM role_permissions WHERE permission_id = ?", {
        replacements: [permission.id],
      });
      await queryInterface.sequelize.query("DELETE FROM permissions WHERE id = ?", { replacements: [permission.id] });
    }
  },
};
