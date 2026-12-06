#!/bin/sh
set -eu

label="gui/$(id -u)/com.andy.quarterlyperf.node"
domain="gui/$(id -u)"
agent="/Users/andy/Library/LaunchAgents/com.andy.quarterlyperf.node.plist"
source_agent="$(dirname "$0")/deploy/com.andy.quarterlyperf.node.plist"

if [ ! -f "$source_agent" ]; then
    echo "LaunchAgent plist not found: $source_agent" >&2
    exit 1
fi

mkdir -p "$(dirname "$agent")"
cp "$source_agent" "$agent"

# launchctl disable persists across logins and reboots. Clear that override
# before loading the agent so this explicit start opts in to future launches.
launchctl enable "$label"

if launchctl print "$label" >/dev/null 2>&1; then
    launchctl bootout "$label"
fi
launchctl bootstrap "$domain" "$agent"

echo "Started Quarterly Performance Node server. It will start at future logins until stopped with stop-server.sh."
