const cookieParser = require("cookie-parser")
const socketIO = require("socket.io")
const config = require("./config")
const express = require("express")
const tarkine = require("tarkine")
const http = require('http')
const os = require("os")
const { execFileSync } = require("child_process")

function parseCLIArguments(args) {
    const options = {}

    for (let index = 0; index < args.length; index += 1) {
        const argument = args[index]
        if (argument === "-h" || argument === "--help") {
            options.help = true
            continue
        }
        if (argument === "--setup") {
            options.setup = true
            continue
        }
        if (argument === "--version") {
            options.version = true
            continue
        }
        if (argument === "--check-config") {
            options.checkConfig = true
            continue
        }

        const separator = argument.indexOf("=")
        const name = separator === -1 ? argument : argument.slice(0, separator)
        if (!["--port", "--provider", "--providers"].includes(name)) {
            throw new Error(`Unknown option "${argument}"`)
        }

        const value = separator === -1 ? args[++index] : argument.slice(separator + 1)
        if (!value || value.startsWith("--")) {
            throw new Error(`Option ${name} requires a value`)
        }
        options[name.slice(2)] = value
    }

    if (options.provider !== undefined && options.providers !== undefined) {
        throw new Error("Use either --provider or --providers, not both")
    }

    if (options.setup && (options.port !== undefined || options.provider !== undefined || options.providers !== undefined)) {
        throw new Error("--setup cannot be combined with other options")
    }

    if (options.version && Object.keys(options).some(name => name !== "version" && name !== "help")) {
        throw new Error("--version cannot be combined with other options")
    }

    if (options.checkConfig && options.setup) {
        throw new Error("--check-config cannot be combined with --setup")
    }

    if (options.port !== undefined) {
        options.port = Number(options.port)
        if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
            throw new Error("--port must be an integer between 1 and 65535")
        }
    }

    return options
}

let cliOptions
try {
    cliOptions = parseCLIArguments(process.argv.slice(2))
} catch (error) {
    console.error(`${error.message}\nUse --help to see available options.`)
    process.exit(1)
}

if (cliOptions.help) {
    console.log(`Usage: npm start -- [options]

Options:
  -h, --help               Show this help
  --version                Show the app version
  --setup                  Configure and start interactively (not saved)
  --check-config           Validate configuration without starting the app
  --port <port>            HTTP port (default: PORT or ${config.port})
  --provider <name>        Start one remote provider
  --providers <list>       Start comma-separated remote providers

CLI values override environment settings. Use --provider or --providers, not both.
Providers: cloudflared, ngrok, localtunnel, tailscale, custom, none.
`)
    process.exit(0)
}

if (cliOptions.version) {
    console.log(require("./package.json").version)
    process.exit(0)
}

if (cliOptions.setup) {
    const { spawnSync } = require("child_process")
    const setup = spawnSync(process.execPath, [require.resolve("./setup")], {
        env: process.env,
        stdio: "inherit"
    })
    if (setup.error) {
        console.error(`Could not start setup: ${setup.error.message}`)
        process.exit(1)
    }
    process.exit(setup.status === null ? 1 : setup.status)
}

const app = express()
const server = http.createServer(app)
const io = new socketIO.Server(server)
const PORT = cliOptions.port || Number(process.env.PORT) || config.port
const supportedProviders = ["cloudflared", "ngrok", "localtunnel", "tailscale", "custom", "none"]
const remoteProviders = cliOptions.providers !== undefined
    ? cliOptions.providers.split(",").map(provider => provider.trim())
    : cliOptions.provider !== undefined
        ? [cliOptions.provider]
        : process.env.REMOTE_PROVIDERS !== undefined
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

if (cliOptions.checkConfig) {
    const errors = []
    if (!config.username || !config.password) {
        errors.push("APP_USERNAME and APP_PASSWORD must be set")
    }
    if (remoteProviders.includes("ngrok") && !process.env.NGROK_AUTHTOKEN) {
        errors.push("Set NGROK_AUTHTOKEN to use ngrok")
    }
    if (remoteProviders.includes("custom")) {
        try {
            const remoteURL = new URL(process.env.REMOTE_URL)
            if (remoteURL.protocol !== "https:") {
                errors.push("REMOTE_URL must use HTTPS")
            }
        } catch {
            errors.push("Set REMOTE_URL to a valid HTTPS URL to use the custom provider")
        }
    }

    if (errors.length) {
        console.error(`Configuration invalid:\n- ${errors.join("\n- ")}`)
        process.exit(1)
    }

    console.log("Configuration valid.")
    console.log(`Port: ${PORT}`)
    console.log(`Remote providers: ${remoteProviders.join(", ")}`)
    console.log("Login credentials: configured")
    process.exit(0)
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