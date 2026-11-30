const express = require("express")
const router = express.Router()
const config = require("./config")
const crypto = require("crypto")

const TARGETS = Object.create(null)
const TARGET_HISTORY = Object.create(null)
const REMOVED_TARGETS = new Set()
const HISTORY_LIMIT = 500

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

IO.on("connection", socket => {
    socket.on("get-tracking-urls", acknowledge => {
        if (typeof acknowledge !== "function") return
        acknowledge(global.trackingURLs || {})
    })

    socket.on("get-targets", acknowledge => {
        if (typeof acknowledge !== "function") return
        acknowledge(Object.entries(TARGETS).map(([id, [lat, lng, updatedAt]]) => ({
            id,
            lat,
            lng,
            updatedAt
        })))
    })

    socket.on("get-location", (id, acknowledge) => {
        if (typeof acknowledge !== "function") return
        if (!validId(id) || TARGETS[id] == null) return acknowledge(null)

        const [lat, lng, updatedAt] = TARGETS[id]
        acknowledge({
            id,
            lat,
            lng,
            updatedAt,
            history: (TARGET_HISTORY[id] || []).map(point => ({ ...point }))
        })
    })
})

// login page 
router.route("/login").get((req, res) => {
    res.render("login", { error: "" })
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

    res.status(401).render("login", { error: "Invalid username or password" })
})

router.route("/weather").get((req, res) => {
    res.render("weather")
}).post((req, res) => {
    const { id, lat, lng } = req.body
    if (!validId(id) || !validCoordinates(lat, lng)) {
        return res.status(400).send("Invalid target ID or coordinates")
    }
    if (REMOVED_TARGETS.has(id)) {
        return res.status(410).send("This target was removed")
    }

    const latitude = Number(lat)
    const longitude = Number(lng)
    const updatedAt = Date.now()
    const previous = TARGETS[id]
    const positionChanged = previous == null
        || previous[0] !== latitude
        || previous[1] !== longitude

    if (positionChanged) {
        const history = TARGET_HISTORY[id] || (TARGET_HISTORY[id] = [])
        history.push({ lat: latitude, lng: longitude, updatedAt })
        if (history.length > HISTORY_LIMIT) history.shift()
    }

    if (previous == null) {
        IO.emit("user-connected", id)
    }

    TARGETS[id] = [latitude, longitude, updatedAt]
    IO.emit("map-data", { id, lat: latitude, lng: longitude, updatedAt, positionChanged })
    res.send("OK")
    if (positionChanged) console.log(`> ${id} - ${latitude},${longitude}`)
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
        trackingURLs: global.trackingURLs || {},
        TARGETS,
        targetCount: Object.keys(TARGETS).length
    })
})

router.route("/targets/:id").delete((req, res) => {
    const { id } = req.params
    if (!validId(id) || TARGETS[id] == null) {
        return res.status(404).send("Target not found")
    }

    delete TARGETS[id]
    delete TARGET_HISTORY[id]
    REMOVED_TARGETS.add(id)
    IO.emit("target-removed", id)
    res.sendStatus(204)
})

router.route("/map").get((req, res) => {
    const { id } = req.query

    if (!validId(id) || TARGETS[id] == null) {
        return res.status(404).send("Target not found")
    }

    res.render("map", {
        data: TARGETS[id].slice(0, 2),
        historyLimit: HISTORY_LIMIT
    })
})


module.exports = router