const crypto = require("crypto")

module.exports = {
    port: Number(process.env.PORT) || 6589,
    username: process.env.APP_USERNAME,
    password: process.env.APP_PASSWORD,
    token: process.env.APP_TOKEN || crypto.randomBytes(32).toString("hex")
}