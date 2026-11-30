const cookieParser = require("cookie-parser")
const socketIO = require("socket.io")
const config = require("./config")
const express = require("express")
const tarkine = require("tarkine")
const http = require('http')
const os = require("os")

const app = express()
const server = http.createServer(app)
const io = new socketIO.Server(server)
const PORT = process.env.PORT || config.port
global.remoteURL

global.IO = io

if (!config.username || !config.password) {
    console.error("APP_USERNAME and APP_PASSWORD must be set")
    process.exit(1)
}

io.use((socket, next) => {
    const cookies = (socket.handshake.headers.cookie || "")
        .split(";")
        .map(part => part.trim())
        .map(part => part.split("="))
        .reduce((result, [name, value]) => {
            if (name) {
                try {
                    result[name] = decodeURIComponent(value || "")
                } catch {
                    result[name] = ""
                }
            }
            return result
        }, {})

    if (cookies.token === config.token) {
        next()
    } else {
        next(new Error("Unauthorized"))
    }
})

app.set("view engine", "html")
app.engine("html", tarkine.renderFile)
app.use(cookieParser())
app.use(express.urlencoded({ extended: false }))
app.use(express.static(__dirname + "/public"))
app.use(express.json())

app.use("/", require("./router"))

server.listen(PORT, "0.0.0.0", async () => {
    const localURL = `http://localhost:${PORT}`
    const addresses = Object.values(os.networkInterfaces())
        .flat()
        .filter(address => address && address.family === "IPv4" && !address.internal)
    const lanURL = addresses.length
        ? `http://${addresses[0].address}:${PORT}`
        : null

    remoteURL = lanURL || localURL
    console.log(`LOCAL  : ${localURL}`)
    if (lanURL) console.log(`LAN    : ${lanURL}`)

    if (process.env.DISABLE_TUNNEL !== "1") {
        try {
            const { tunnel: cloudflaredTunnel } = require("cloudflared")
            remoteURL = (await cloudflaredTunnel({
                "--url": localURL
            }).url) || remoteURL
        } catch (error) {
            console.log(`Tunnel unavailable: ${error.message}`)
        }
    }

    console.log(`REMOTE : ${remoteURL}`)
})