const cookieParser = require("cookie-parser")
const socketIO = require("socket.io")
const config = require("./config")
const express = require("express")
const tarkine = require("tarkine")
const http = require('http')
const os = require("os")
const { execFileSync } = require("child_process")

const app = express()
const server = http.createServer(app)
const io = new socketIO.Server(server)
const PORT = Number(process.env.PORT) || config.port
const supportedProviders = ["cloudflared", "ngrok", "localtunnel", "tailscale", "custom", "none"]
const remoteProviders = process.env.REMOTE_PROVIDERS !== undefined
    ? process.env.REMOTE_PROVIDERS.split(",").map(provider => provider.trim())
    : [process.env.REMOTE_PROVIDER
        || (process.env.DISABLE_TUNNEL === "1" ? "none" : "cloudflared")]
const remoteTunnels = new Map()
let tailscaleFunnelStarted = false
global.trackingURLs = {}

global.IO = io

for (const provider of remoteProviders) {
    if (!supportedProviders.includes(provider)) {
        throw new Error(`Unsupported remote provider "${provider}". Choose: ${supportedProviders.join(", ")}`)
    }
}

if (new Set(remoteProviders).size !== remoteProviders.length) {
    throw new Error("REMOTE_PROVIDERS must not contain duplicate providers")
}

if (remoteProviders.includes("none") && remoteProviders.length > 1) {
    throw new Error('"none" cannot be combined with other remote providers')
}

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

async function startRemoteProvider(provider, localURL) {
    if (provider === "none") return null

    function normalizeRemoteURL(value) {
        if (typeof value !== "string") throw new Error("Tunnel did not provide a URL")

        const remoteURL = new URL(value)
        if (remoteURL.protocol !== "https:") {
            throw new Error("Remote access URL must use HTTPS so browser location access works")
        }
        return remoteURL.toString().replace(/\/+$/, "")
    }

    if (provider === "custom") {
        if (!process.env.REMOTE_URL) {
            throw new Error("Set REMOTE_URL when using the custom provider")
        }

        return normalizeRemoteURL(process.env.REMOTE_URL)
    }

    if (provider === "cloudflared") {
        const { tunnel } = require("cloudflared")
        const remoteTunnel = tunnel({ "--url": localURL })
        remoteTunnels.set(provider, remoteTunnel)
        return normalizeRemoteURL(await remoteTunnel.url)
    }

    if (provider === "ngrok") {
        if (!process.env.NGROK_AUTHTOKEN) {
            throw new Error("Set NGROK_AUTHTOKEN to use ngrok")
        }

        const ngrok = require("@ngrok/ngrok")
        const remoteTunnel = await ngrok.forward({ addr: PORT, authtoken_from_env: true })
        remoteTunnels.set(provider, remoteTunnel)
        return normalizeRemoteURL(remoteTunnel.url())
    }

    if (provider === "localtunnel") {
        const remoteTunnel = await require("localtunnel")({ port: PORT })
        remoteTunnels.set(provider, remoteTunnel)
        return normalizeRemoteURL(remoteTunnel.url)
    }

    const tailscaleBin = process.env.TAILSCALE_BIN || "tailscale"
    execFileSync(tailscaleBin, [
        "funnel",
        "--bg",
        "--yes",
        "--https=443",
        `http://127.0.0.1:${PORT}`
    ], { stdio: "ignore" })
    tailscaleFunnelStarted = true

    const status = JSON.parse(execFileSync(tailscaleBin, ["status", "--json"], { encoding: "utf8" }))
    const dnsName = status.Self && status.Self.DNSName
    if (!dnsName) throw new Error("Could not read the Tailscale device DNS name")
    return normalizeRemoteURL(`https://${dnsName.replace(/\.$/, "")}`)
}

process.on("exit", () => {
    if (!tailscaleFunnelStarted) return

    try {
        execFileSync(process.env.TAILSCALE_BIN || "tailscale", ["funnel", "--https=443", "off"], { stdio: "ignore" })
    } catch (error) {
        console.error(`Could not stop Tailscale Funnel: ${error.message}`)
    }
})

async function stopRemoteProviders() {
    for (const [provider, remoteTunnel] of remoteTunnels) {
        try {
            if (typeof remoteTunnel.stop === "function") {
                await remoteTunnel.stop()
            } else if (typeof remoteTunnel.close === "function") {
                await remoteTunnel.close()
            }
        } catch (error) {
            console.error(`Could not stop ${provider} remote tunnel: ${error.message}`)
        }
    }
    remoteTunnels.clear()
}

function shutdown() {
    io.close(async () => {
        try {
            await stopRemoteProviders()
        } catch (error) {
            console.error(`Could not stop remote tunnel: ${error.message}`)
        }
    })
}

process.once("SIGINT", shutdown)
process.once("SIGTERM", shutdown)

server.listen(PORT, "0.0.0.0", async () => {
    const localURL = `http://localhost:${PORT}`
    const addresses = Object.values(os.networkInterfaces())
        .flat()
        .filter(address => address && address.family === "IPv4" && !address.internal)
    const lanURL = addresses.length
        ? `http://${addresses[0].address}:${PORT}`
        : null

    const trackingURLs = { Local: localURL }
    if (lanURL) trackingURLs.LAN = lanURL
    global.trackingURLs = trackingURLs

    let remoteURL = lanURL || localURL
    console.log(`LOCAL  : ${localURL}`)
    if (lanURL) console.log(`LAN    : ${lanURL}`)

    await Promise.all(remoteProviders.map(async provider => {
        try {
            const tunnelURL = await startRemoteProvider(provider, localURL)
            if (tunnelURL) {
                remoteURL = tunnelURL
                trackingURLs[`Public (${provider})`] = tunnelURL
                io.emit("tracking-urls", trackingURLs)
                console.log(`PUBLIC (${provider}) : ${tunnelURL}`)
            }
        } catch (error) {
            console.error(`${provider} remote access unavailable: ${error.message}`)
            console.error("Other configured providers and local/LAN access remain available.")
        }
    }))

    if (Object.keys(trackingURLs).some(label => label.startsWith("Public ("))) {
        console.log("REMOTE : Use the public URLs listed above.")
    } else {
        console.log(`REMOTE : ${remoteURL}`)
    }
})