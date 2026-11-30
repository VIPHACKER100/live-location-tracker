# Live Location Tracker

Tracks live GPS coordinates and displays them on a real-time map.

## Prerequisites

- Node.js 16 or higher
- npm
- Git

## Installation

1. Clone the repository:

```bash
git clone https://github.com/madhanmaaz/live-location-tracker.git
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

### Termux

Install dependencies and run without the Cloudflare tunnel:

```bash
pkg update
pkg install nodejs git
git clone https://github.com/madhanmaaz/live-location-tracker.git
cd live-location-tracker
npm install
npm run termux
```

Use the `LAN` address printed in the terminal from a browser on the same Wi-Fi network.

## Environment Variables

| Variable | Required | Description |
|---|---:|---|
| `APP_USERNAME` | Yes | Login username |
| `APP_PASSWORD` | Yes | Login password |
| `APP_TOKEN` | No | Persistent authentication token; a random token is generated when omitted |
| `PORT` | No | HTTP port; defaults to `6589` |
| `DISABLE_TUNNEL` | No | Set to `1` to disable Cloudflare tunneling |

Example:

```bash
APP_USERNAME="your-username" \
APP_PASSWORD="your-password" \
APP_TOKEN="replace-with-a-long-random-value" \
PORT=6589 \
npm start
```