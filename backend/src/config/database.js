const { Sequelize } = require("sequelize");
const env = require("./env");

// Managed MySQL-compatible databases (production: TiDB Cloud) require a TLS
// connection. Enable with DB_SSL=true. We don't ship a CA file, so validation
// is relaxed by default; set DB_SSL_REJECT_UNAUTHORIZED=true to enforce strict
// cert checks. Production does: TiDB Cloud's certificate is from Let's Encrypt,
// which Node trusts out of the box.
const dialectOptions =
  process.env.DB_SSL === "true"
    ? { ssl: { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === "true" } }
    : {};

const sequelize = new Sequelize(env.db.name, env.db.user, env.db.pass, {
  host: env.db.host,
  port: env.db.port,
  dialect: "mysql",
  dialectOptions,
  logging: env.isProduction || env.isTest ? false : (msg) => console.debug(msg),
  define: {
    underscored: true, // snake_case columns
    timestamps: true,
  },
  pool: {
    // Size to the database's connection limit with DB_POOL_MAX. TiDB Cloud's
    // free tier allows 400 (production uses 10); some free MySQL hosts allow
    // only a handful. Idle connections close after 10s, well inside TiDB's
    // ~340s idle cut-off.
    max: parseInt(process.env.DB_POOL_MAX || "10", 10),
    min: 0,
    acquire: 30000,
    idle: 10000,
  },
});

module.exports = sequelize;
