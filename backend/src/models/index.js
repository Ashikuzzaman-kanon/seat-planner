const sequelize = require("../config/database");
const User = require("./User");
const Role = require("./Role");
const Permission = require("./Permission");
const RolePermission = require("./RolePermission");
const UserRole = require("./UserRole");
const RefreshToken = require("./RefreshToken");
const Setting = require("./Setting");
const TrainName = require("./TrainName");
const CoachType = require("./CoachType");
const CoachClass = require("./CoachClass");
const SeatPlan = require("./SeatPlan");
const Station = require("./Station");
const RouteStop = require("./RouteStop");
const FareRule = require("./FareRule");
const FareTableEntry = require("./FareTableEntry");
const SeatAttribute = require("./SeatAttribute");
const TrainCoach = require("./TrainCoach");
const TrainSchedule = require("./TrainSchedule");
const Trip = require("./Trip");
const TripCoach = require("./TripCoach");
const TripSeat = require("./TripSeat");
const SeatSegmentBooking = require("./SeatSegmentBooking");
const TrainQuotaRule = require("./TrainQuotaRule");
const TripSeatQuota = require("./TripSeatQuota");
const Wallet = require("./Wallet");
const WalletTransaction = require("./WalletTransaction");
const SeatHold = require("./SeatHold");
const Booking = require("./Booking");
const Ticket = require("./Ticket");
const Payment = require("./Payment");
const Refund = require("./Refund");
const RefundSegment = require("./RefundSegment");
const ApprovalRequest = require("./ApprovalRequest");
const WaitlistEntry = require("./WaitlistEntry");
const TicketScan = require("./TicketScan");
const TicketReport = require("./TicketReport");
const AccountHold = require("./AccountHold");
const Job = require("./Job");
const DemoRecord = require("./DemoRecord");
const Notification = require("./Notification");
const Subscription = require("./Subscription");
const UserSubscription = require("./UserSubscription");
const SubscriptionPlatform = require("./SubscriptionPlatform");
const UserDevice = require("./UserDevice");
const UserDeviceRefusal = require("./UserDeviceRefusal");
const AccountRestriction = require("./AccountRestriction");
const SubscriptionVersionRule = require("./SubscriptionVersionRule");
const SubscriptionVersionBlock = require("./SubscriptionVersionBlock");
const SubscriptionAppNotice = require("./SubscriptionAppNotice");
const AppToken = require("./AppToken");
const RailwayTimetable = require("./RailwayTimetable");
const FeatureSwitch = require("./FeatureSwitch");
const FeatureSwitchTarget = require("./FeatureSwitchTarget");
const AllocationTrain = require("./AllocationTrain");
const AllocationPair = require("./AllocationPair");
const AllocationClass = require("./AllocationClass");
const AllocationUpload = require("./AllocationUpload");
const PublicVisit = require("./PublicVisit");
const PublicVisitDay = require("./PublicVisitDay");
const UsageEvent = require("./UsageEvent");
const UsageRun = require("./UsageRun");
const UsageDay = require("./UsageDay");
const UsageUpload = require("./UsageUpload");
const UsageAccount = require("./UsageAccount");
const UsageLogin = require("./UsageLogin");
const UsageLoginDay = require("./UsageLoginDay");
const demoCapture = require("../utils/demoCapture");

const models = {
  User,
  Role,
  Permission,
  RolePermission,
  UserRole,
  RefreshToken,
  Setting,
  TrainName,
  CoachType,
  CoachClass,
  SeatPlan,
  Station,
  RouteStop,
  FareRule,
  FareTableEntry,
  SeatAttribute,
  TrainCoach,
  TrainSchedule,
  Trip,
  TripCoach,
  TripSeat,
  SeatSegmentBooking,
  TrainQuotaRule,
  TripSeatQuota,
  Wallet,
  WalletTransaction,
  SeatHold,
  Booking,
  Ticket,
  Payment,
  Refund,
  RefundSegment,
  ApprovalRequest,
  WaitlistEntry,
  TicketScan,
  TicketReport,
  AccountHold,
  Job,
  DemoRecord,
  Notification,
  Subscription,
  UserSubscription,
  SubscriptionPlatform,
  UserDevice,
  UserDeviceRefusal,
  AccountRestriction,
  SubscriptionVersionRule,
  SubscriptionVersionBlock,
  SubscriptionAppNotice,
  AppToken,
  RailwayTimetable,
  FeatureSwitch,
  FeatureSwitchTarget,
  AllocationTrain,
  AllocationPair,
  AllocationClass,
  AllocationUpload,
  PublicVisit,
  PublicVisitDay,
  UsageEvent,
  UsageRun,
  UsageDay,
  UsageUpload,
  UsageAccount,
  UsageLogin,
  UsageLoginDay,
};

// Wire up associations for any model that declares them.
Object.values(models).forEach((model) => {
  if (typeof model.associate === "function") {
    model.associate(models);
  }
});

// Notes every row the demo data creates, so it can be removed again exactly.
demoCapture.install(sequelize, DemoRecord);

module.exports = { sequelize, ...models };
