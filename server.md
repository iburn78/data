# Local Web Services

This Mac runs two local websites behind Cloudflare Tunnel:

- `quarterlyperf.com` and `www.quarterlyperf.com` → Node on `127.0.0.1:3000`
- `issuetracker.info` and `www.issuetracker.info` → Apache on port `80`, which proxies to Gunicorn on `127.0.0.1:8001`

Cloudflare Tunnel starts at system boot. Node and Gunicorn are user LaunchAgents and can start when Andy logs in if enabled. Apache is a separate system service.

## Service overview

| Service | Job | Startup manager | Logs | Current state checked 2026-12-02 |
|---|---|---|---|---|
| Apache (`httpd`) | Receives IssueTracker requests on port 80; proxies to Gunicorn | `apachectl` (manual system service) | `/private/var/log/apache2/access_log`, `/private/var/log/apache2/error_log` | Running; PID file is `/private/var/run/httpd.pid` |
| Gunicorn | Runs the IssueTracker Django app on `127.0.0.1:8001` | LaunchAgent `com.andy.issuetracker.gunicorn` | `~/Library/Logs/issuetracker-gunicorn.log`, `~/Library/Logs/issuetracker-gunicorn-error.log` | Running |
| Node.js | Runs Quarterly Performance on `127.0.0.1:3000` | LaunchAgent `com.andy.quarterlyperf.node` | `~/Library/Logs/quarterlyperf-node.log` (stdout and stderr) | Check with `launchctl print` |
| Cloudflare Tunnel | Publishes the configured hostnames | LaunchDaemon `com.cloudflare.cloudflared` | `/Library/Logs/com.cloudflare.cloudflared.out.log`, `/Library/Logs/com.cloudflare.cloudflared.err.log` | Running |

To check listeners:

```bash
sudo lsof -nP -iTCP:80 -sTCP:LISTEN
lsof -nP -iTCP:8001 -sTCP:LISTEN
lsof -nP -iTCP:3000 -sTCP:LISTEN
```

## Node.js / Quarterly Performance

The LaunchAgent runs `/opt/homebrew/bin/node /Users/andy/projects/data/node/server.js` from `/Users/andy/projects/data/node`. `start-server.sh` opts in to starting at future logins and keeps the server running. `stop-server.sh` opts out persistently and stops it. The server binds to `127.0.0.1:3000`; Cloudflare Tunnel connects to it locally.

### Restart Node

Run this from Terminal whenever you want to restart Node:

```bash
~/projects/data/node/restart-server.sh
```

This uses `launchctl kickstart -k` to restart the managed job. The LaunchAgent must be loaded (normally it is loaded automatically at login).

### Start, stop, and view logs

```bash
~/projects/data/node/start-server.sh
~/projects/data/node/stop-server.sh
~/projects/data/node/show-logs.sh
```

`start-server.sh` installs the workspace LaunchAgent plist, enables the job, and starts it. `RunAtLoad` and `KeepAlive` then make it start at future logins and relaunch it if it exits. `stop-server.sh` persistently disables the job and stops it, including after reboot and login. Run `start-server.sh` again to opt back in. `show-logs.sh` follows the latest 100 lines from the merged log; press Control-C to stop following.

### Node status, start, and stop

```bash
launchctl print gui/$(id -u)/com.andy.quarterlyperf.node
launchctl kickstart gui/$(id -u)/com.andy.quarterlyperf.node
launchctl bootout gui/$(id -u)/com.andy.quarterlyperf.node
```

`kickstart` starts the loaded job if it is stopped. `bootout` stops and unloads it for the current login session. The scripts also use `launchctl disable` / `enable` to persist whether the job should load at later logins.

### Node logs

```bash
~/projects/data/node/show-logs.sh
```

**Rule for future `server.js` changes:** start Python through `python_runner.js` / `runPythonRequest`, send request data as JSON on stdin, and return the JSON result on file descriptor 3. Do not pass request data as command-line arguments or parse stdout as the result. Python stdout and stderr return to Node and are written to the corresponding Node log stream; ordinary `print()` output is log/progress text and cannot corrupt the response consumed by Node.

### Node LaunchAgent files

- Installed job: `~/Library/LaunchAgents/com.andy.quarterlyperf.node.plist`
- Workspace copy: `/Users/andy/projects/data/node/deploy/com.andy.quarterlyperf.node.plist`
- Restart helper: `~/projects/data/node/restart-server.sh`

Installed at `~/Library/LaunchAgents/com.andy.quarterlyperf.node.plist` by `start-server.sh`. Later logins load it only while enabled.

## Apache / IssueTracker front end

Apache uses the macOS system binary `/usr/sbin/httpd`. Its main configuration is `/etc/apache2/httpd.conf`, which includes `/etc/apache2/extra/issuetracker.conf`. That extra file maps `/static/` and `/media/` and proxies application requests to Gunicorn at `127.0.0.1:8001`.

```bash
sudo apachectl -t
sudo apachectl start
sudo apachectl graceful
sudo apachectl stop
sudo lsof -nP -iTCP:80 -sTCP:LISTEN
```

`graceful` reloads Apache without dropping existing connections. Logs:

```bash
tail -f /private/var/log/apache2/error_log
tail -f /private/var/log/apache2/access_log
```

Apache is running. Its PID file is `/private/var/run/httpd.pid`. Use `sudo lsof` when checking its listener because Apache's master process runs as root; an unprivileged `lsof` may not display it. If IssueTracker is unavailable, check the Apache error log and validate its config with `sudo apachectl -t`.

## Gunicorn / IssueTracker application

Gunicorn is an existing LaunchAgent. It runs the Django app from `/Users/andy/projects/issuetracker` with two workers bound to `127.0.0.1:8001`.

```bash
launchctl print gui/$(id -u)/com.andy.issuetracker.gunicorn
launchctl kickstart -k gui/$(id -u)/com.andy.issuetracker.gunicorn
launchctl bootout gui/$(id -u)/com.andy.issuetracker.gunicorn
```

To load it again after `bootout`:

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.andy.issuetracker.gunicorn.plist
```

Logs:

```bash
tail -f ~/Library/Logs/issuetracker-gunicorn.log
tail -f ~/Library/Logs/issuetracker-gunicorn-error.log
```

## Cloudflare Tunnel

Tunnel `run_sites` (ID `ddbdd868-82e0-4fcc-8f43-9c2a36299dfe`) routes the four hostnames above. It is installed as a system LaunchDaemon, so it starts at boot independently from user login.

```bash
sudo launchctl print system/com.cloudflare.cloudflared
sudo launchctl kickstart -k system/com.cloudflare.cloudflared
sudo launchctl bootout system /Library/LaunchDaemons/com.cloudflare.cloudflared.plist
```

To load it again after `bootout`:

```bash
sudo launchctl bootstrap system /Library/LaunchDaemons/com.cloudflare.cloudflared.plist
sudo launchctl kickstart system/com.cloudflare.cloudflared
```

Logs:

```bash
tail -f /Library/Logs/com.cloudflare.cloudflared.err.log
tail -f /Library/Logs/com.cloudflare.cloudflared.out.log
```

Look for `Registered tunnel connection` in the error log. Configuration and credentials are in `/etc/cloudflared/`; do not publish or copy the credentials JSON.

## Install the Node LaunchAgent

The workspace plist is the source copy. After it is installed under `~/Library/LaunchAgents`, load it once:

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.andy.quarterlyperf.node.plist
launchctl kickstart gui/$(id -u)/com.andy.quarterlyperf.node
```

After `start-server.sh` enables the job, macOS loads it on each login. The Mac must be on and Andy must log in for this user LaunchAgent to run; it is not a pre-login system daemon. Cloudflare Tunnel starts at boot.
