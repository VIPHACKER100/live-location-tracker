const express = require("express")
const router = express.Router()
const config = require("./config")
const crypto = require("crypto")

const TARGETS = Object.create(null)

function safeEqual(left, right) {
    if (typeof left !== "string" || typeof right !== "string") return false

    const leftBuffer = Buffer.from(left)
    const rightBuffer = Buffer.from(right)

    return leftBuffer.length === rightBuffer.length
        && crypto.timingSafeEqual(leftBuffer, rightBuffer)
}

function validCoordinates(lat, lng) {
    const isNumeric = value => (
        (typeof value === "number" && Number.isFinite(value))
        || (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)))
    )

    if (!isNumeric(lat) || !isNumeric(lng)) return false

    const latitude = Number(lat)
    const longitude = Number(lng)

    return latitude >= -90
        && latitude <= 90
        && longitude >= -180
        && longitude <= 180
}

function validId(id) {
    return typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id)
}

// login page 
router.route("/login").get((req, res) => {
    res.render("login")
}).post((req, res) => {
    const { username, password } = req.body

    if (safeEqual(config.username, username) && safeEqual(config.password, password)) {
        res.cookie("token", config.token, {
            httpOnly: true,
            sameSite: "strict",
            secure: req.secure || req.get("x-forwarded-proto") === "https",
            maxAge: 24 * 60 * 60 * 1000
        })
        return res.redirect("/")
    }

    res.status(401).send("Invalid username or password")
})

router.route("/weather").get((req, res) => {
    res.render("weather")
}).post((req, res) => {
    const { id, lat, lng } = req.body
    if (!validId(id) || !validCoordinates(lat, lng)) {
        return res.status(400).send("Invalid target ID or coordinates")
    }

    const latitude = Number(lat)
    const longitude = Number(lng)

    if (TARGETS[id] == null) {
        IO.emit("user-connected", id)
    }

    TARGETS[id] = [latitude, longitude]
    IO.emit("map-data", { id, lat: latitude, lng: longitude })
    res.send("OK")
    console.log(`> ${id} - ${TARGETS[id]}`)
})

// token checking
router.use(function checkToken(req, res, next) {
    const token = req.cookies.token

    if (safeEqual(token, config.token)) {
        next()
    } else {
        res.clearCookie("token").redirect("/login")
    }
})

router.route("/").get((req, res) => {
    res.render("home", {
        TARGETS
    })
})

router.route("/map").get((req, res) => {
    const { id } = req.query

    if (!validId(id) || TARGETS[id] == null) {
        return res.status(404).send("Target not found")
    }

    res.render("map", {
        data: TARGETS[id]
    })
})


module.exports = router