const express = require("express");
const router = express.Router();
const authenticate = require("../middleware/auth");
const { requirePermission } = require("../middleware/authorize");
const validate = require("../middleware/validate");
const ctrl = require("../controllers/seatPlanController");
const {
  idRule,
  createPlanRules,
  updatePlanRules,
  rejectRules,
  templateRules,
  detailsRules,
  replaceRules,
  copyTrainRules,
} = require("../validators/seatPlanValidators");
const { PERMISSIONS } = require("../constants/permissions");

router.use(authenticate);

// Read — anyone who can view plans (visibility is further scoped in the service).
router.get("/", requirePermission(PERMISSIONS.PLAN_VIEW), ctrl.listPlans);
router.get("/:id", requirePermission(PERMISSIONS.PLAN_VIEW), idRule, validate, ctrl.getPlan);

// Create / update / delete — planners and above.
router.post("/", requirePermission(PERMISSIONS.PLAN_CREATE), createPlanRules, validate, ctrl.createPlan);
router.put("/:id", requirePermission(PERMISSIONS.PLAN_UPDATE), idRule, updatePlanRules, validate, ctrl.updatePlan);
router.delete("/:id", requirePermission(PERMISSIONS.PLAN_DELETE), idRule, validate, ctrl.deletePlan);

// Templates: plans moved there (one or several), and back again.
router.post("/templates", requirePermission(PERMISSIONS.PLAN_UPDATE), templateRules, validate, ctrl.moveToTemplates);
router.post("/:id/restore", requirePermission(PERMISSIONS.PLAN_UPDATE), idRule, validate, ctrl.restore);

// A train's plans copied to another train: a new plan for each coach chosen.
router.post("/copy-train", requirePermission(PERMISSIONS.PLAN_CREATE), copyTrainRules, validate, ctrl.copyTrain);

// When a new plan clashes with this one: change this one's train or coach,
// or replace its layout (through approval, keeping the old as a template).
router.post("/:id/details", requirePermission(PERMISSIONS.PLAN_UPDATE), idRule, detailsRules, validate, ctrl.changeDetails);
router.post("/:id/replace", requirePermission(PERMISSIONS.PLAN_CREATE), idRule, replaceRules, validate, ctrl.replace);

// Change an approved plan: open an editable copy of it (or the one already open).
router.post("/:id/revise", requirePermission(PERMISSIONS.PLAN_UPDATE), idRule, validate, ctrl.revise);

// Submit a draft/rejected plan for approval.
router.post("/:id/submit", requirePermission(PERMISSIONS.PLAN_UPDATE), idRule, validate, ctrl.submitPlan);

// Approve / reject — admins and super admins.
router.post("/:id/approve", requirePermission(PERMISSIONS.PLAN_APPROVE), idRule, validate, ctrl.approvePlan);
router.post("/:id/reject", requirePermission(PERMISSIONS.PLAN_APPROVE), idRule, rejectRules, validate, ctrl.rejectPlan);

module.exports = router;
