# Live Location Tracker

Tracks live GPS coordinates and displays them on a real-time map.
Location sharing starts only after the device user presses the tracking button and grants browser permission. Do not track anyone without their informed consent.

## Prerequisites

- Node.js 16 or higher
- npm
- Git

## Installation

1. Clone the repository:

```bash
git clone https://github.com/VIPHACKER100/live-location-tracker.git
cd live-location-tracker
```

2. Install dependencies:

```bash
npm install
```

3. Configure login credentials:

### Windows (PowerShell)

```powershell
$env:APP_USERNAME="your-username"
$env:APP_PASSWORD="your-password"
```

Set them permanently:

```powershell
[Environment]::SetEnvironmentVariable("APP_USERNAME", "your-username", "User")
[Environment]::SetEnvironmentVariable("APP_PASSWORD", "your-password", "User")
```

### Termux

```bash
export APP_USERNAME="your-username"
export APP_PASSWORD="your-password"
```

Both credentials are required. The app stops at startup if either value is missing.

## Running

### Windows or desktop

With credentials set in the current shell:

```bash
npm start
```

The server listens on all network interfaces. Open `http://localhost:6589/login`.

CLI flags can override the port and remote provider settings:

```powershell
npm start -- --help
npm start -- --version
npm start -- --check-config
npm start -- --setup
npm start -- --port 7000 --provider none
npm start -- --providers cloudflared,ngrok
```

| Option | Description |
|---|---|
| `--help`, `-h` | Show available commands and providers |
| `--version` | Print the app version |
| `--check-config` | Check required settings and show the effective port/providers; does not start the app or test connectivity |
| `--setup` | Prompt for credentials, port, and providers, then start for this run only |
| `--port <port>` | Override the listening port |
| `--provider <name>` | Select one remote provider |
| `--providers <list>` | Select multiple comma-separated providers |

`--setup` requires an interactive terminal. Its password is masked, and answers are not saved. Provider secrets such as `NGROK_AUTHTOKEN` must already be available in the environment. Use either `--provider` or `--providers`, not both. CLI options take precedence over environment variables; otherwise `REMOTE_PROVIDERS` takes precedence over `REMOTE_PROVIDER`. Set credentials with `APP_USERNAME` and `APP_PASSWORD`, not command-line arguments.

### Termux

Install dependencies and run without the Cloudflare tunnel:

```bash
pkg update
pkg install nodejs git
git clone https://github.com/VIPHACKER100/live-location-tracker.git
cd live-location-tracker
npm install
npm run termux
```

Use the `LAN` address printed in the terminal to open the dashboard from a browser on the same Wi-Fi network. Browser geolocation generally requires a secure context: `localhost` works over HTTP, but a LAN URL such as `http://192.168.x.x` may not. To share location from another device, use an HTTPS tunnel or configure HTTPS locally.

## Remote Access Providers

Cloudflare Tunnel is the default. Choose one provider with `REMOTE_PROVIDER`, or start multiple providers with a comma-separated `REMOTE_PROVIDERS` list:

| Provider | Setup |
|---|---|
| `cloudflared` | Default; no extra configuration |
| `ngrok` | Set `NGROK_AUTHTOKEN` |
| `localtunnel` | No token required |
| `tailscale` | Requires Tailscale installed, signed in, and Funnel enabled |
| `custom` | Set `REMOTE_URL` to an HTTPS URL from a tunnel you start separately |
| `none` | Do not start a remote tunnel; use local/LAN access |

For example, to expose the app through Cloudflare Tunnel and ngrok at the same time:

```powershell
$env:REMOTE_PROVIDERS="cloudflared,ngrok"
$env:NGROK_AUTHTOKEN="your-ngrok-token"
npm start
```

Each configured provider starts independently. Its public URL appears in the dashboard when ready; a provider that fails does not stop the others. If `REMOTE_PROVIDERS` is unset, the app uses `REMOTE_PROVIDER`; if both are unset, Cloudflare Tunnel is the default unless tunneling is disabled.

Examples (PowerShell):

```powershell
$env:REMOTE_PROVIDER="ngrok"
$env:NGROK_AUTHTOKEN="your-ngrok-token"
npm start
```

```powershell
$env:REMOTE_PROVIDER="localtunnel"
npm start
```

For Termux or another Bash shell:

```bash
export REMOTE_PROVIDER="localtunnel"
npm run termux
```

For Tailscale, the app configures Funnel on HTTPS port 443 and turns it off when the app exits:

```powershell
$env:REMOTE_PROVIDER="tailscale"
npm start
```

For a custom tunnel, start your tunnel separately, then provide its public HTTPS URL:

```powershell
$env:REMOTE_PROVIDER="custom"
$env:REMOTE_URL="https://your-public-host.example"
npm start
```

`REMOTE_PROVIDER` overrides `DISABLE_TUNNEL`. `npm run termux` disables tunneling unless a provider is explicitly selected.
Remote tunnels expose the app to the internet. Use strong login credentials and keep provider tokens out of source control.

## Fraud and Scam Safety

- Never share passwords, one-time codes, payment PINs, or recovery codes with callers or people who contact you unexpectedly.
- Verify payment, account, and support requests through an official website or phone number you find independently. Avoid unexpected links, QR codes, and app downloads.
- Do not grant location access or remote-device access to someone you do not trust. This tracker does not verify a person's identity, and reported locations can be inaccurate or spoofed.
- Treat public tracking URLs as sensitive: share them only with trusted people and only with the tracked device owner's informed consent. Stop the app or set `REMOTE_PROVIDER=none` when public access is not needed.
- If you suspect fraud, contact your bank or payment provider through its official channel, preserve messages and transaction details, and report it to the relevant local authorities.

## Dashboard

The authenticated dashboard lists the local, LAN, and each active public-tunnel tracking URL, each with its own copy button. It also supports searching and sorting targets by name or latest report, opening or copying each target's map link, and removing targets. Removed targets are blocked from reporting again while the server is running; an active sharing device receives a new target ID on its next report.

The dashboard shows time since each device's last report and can export target IDs, precise coordinates, and timestamps as CSV. Exported location data is sensitive; store and share it carefully. A light/dark theme preference is saved in the current browser. Targets, locations, and trails are held in memory and cleared when the server restarts; a device still sharing may reappear after its next report.

The live map includes follow/pause and recenter controls, coordinate and map-link copying, street/satellite layers, and a dashboard link. Its trail keeps the latest 500 distinct location changes in memory and is cleared when the server restarts.

## Environment Variables

| Variable | Required | Description |
|---|---:|---|
| `APP_USERNAME` | Yes | Login username |
| `APP_PASSWORD` | Yes | Login password |
| `APP_TOKEN` | No | Persistent authentication token; a random token is generated when omitted |
| `PORT` | No | HTTP port; defaults to `6589` |
| `REMOTE_PROVIDER` | No | `cloudflared` (default), `ngrok`, `localtunnel`, `tailscale`, `custom`, or `none` |
| `REMOTE_PROVIDERS` | No | Comma-separated list of providers to start together; takes precedence over `REMOTE_PROVIDER` |
| `REMOTE_URL` | For `custom` | Public HTTPS URL of an externally started tunnel |
| `NGROK_AUTHTOKEN` | For `ngrok` | ngrok account authentication token |
| `TAILSCALE_BIN` | No | Tailscale CLI executable path; defaults to `tailscale` |
| `DISABLE_TUNNEL` | No | Set to `1` to default to local/LAN only (unless a provider setting is set) |

Example:

```bash
APP_USERNAME="your-username" \
APP_PASSWORD="your-password" \
APP_TOKEN="replace-with-a-long-random-value" \
PORT=6589 \
npm start
```