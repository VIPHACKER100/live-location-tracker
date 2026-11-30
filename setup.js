const readline = require("readline")
const path = require("path")

function askLine(question, defaultValue) {
    const prompt = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    })

    return new Promise(resolve => {
        const suffix = defaultValue ? ` [${defaultValue}]` : ""
        prompt.question(`${question}${suffix}: `, answer => {
            prompt.close()
            resolve(answer.trim() || defaultValue)
        })
    })
}

function askPassword() {
    const input = process.stdin
    const wasRaw = input.isRaw
    let password = ""

    readline.emitKeypressEvents(input)
    input.setRawMode(true)
    input.resume()
    process.stdout.write("Dashboard password: ")

    return new Promise((resolve, reject) => {
        function cleanup() {
            input.removeListener("keypress", onKeypress)
            input.setRawMode(Boolean(wasRaw))
            process.stdout.write("\n")
        }

        function onKeypress(character, key = {}) {
            if (key.ctrl && (key.name === "c" || key.name === "d")) {
                cleanup()
                reject(new Error("Setup cancelled"))
            } else if (key.name === "return" || key.name === "enter") {
                cleanup()
                resolve(password)
            } else if (key.name === "backspace") {
                password = Array.from(password).slice(0, -1).join("")
                process.stdout.write("\b \b")
            } else if (character && !key.ctrl && !key.meta) {
                password += character
                process.stdout.write("*".repeat(Array.from(character).length))
            }
        }

        input.on("keypress", onKeypress)
    })
}

function parsePort(value) {
    const port = Number(value)
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("Port must be an integer between 1 and 65535")
    }
    return port
}

async function runSetup() {
    if (!process.stdin.isTTY || !process.stdout.isTTY || typeof process.stdin.setRawMode !== "function") {
        throw new Error("Interactive setup requires a terminal")
    }

    const username = await askLine("Dashboard username", process.env.APP_USERNAME || "")
    if (!username) throw new Error("Username is required")

    const password = await askPassword()
    if (!password) throw new Error("Password is required")

    const portValue = await askLine("HTTP port", process.env.PORT || "6589")
    const port = parsePort(portValue)
    const defaultProviders = process.env.REMOTE_PROVIDERS
        || process.env.REMOTE_PROVIDER
        || (process.env.DISABLE_TUNNEL === "1" ? "none" : "cloudflared")
    const providers = await askLine("Remote provider(s), comma-separated", defaultProviders)
    if (!providers) throw new Error("At least one remote provider is required")

    process.env.APP_USERNAME = username
    process.env.APP_PASSWORD = password
    process.argv = [
        process.execPath,
        path.join(__dirname, "server.js"),
        "--port",
        String(port),
        "--providers",
        providers
    ]

    console.log("Starting with temporary settings; they will not be saved.")
    require("./server")
}

runSetup().catch(error => {
    console.error(`Setup failed: ${error.message}`)
    process.exitCode = 1
})
