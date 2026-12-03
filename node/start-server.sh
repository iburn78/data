#!/bin/sh
set -eu

label="gui/$(id -u)/com.andy.quarterlyperf.node"
domain="gui/$(id -u)"
agent="/Users/andy/Library/LaunchAgents/com.andy.quarterlyperf.node.plist"

if launchctl print "$label" >/dev/null 2>&1; then
    launchctl kickstart "$label"
else
    if [ ! -f "$agent" ]; then
        echo "LaunchAgent plist not found: $agent" >&2
        exit 1
    fi
    launchctl bootstrap "$domain" "$agent"
fi

echo "Started Quarterly Performance Node server. It will start at future logins."
