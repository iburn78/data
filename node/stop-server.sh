#!/bin/sh
set -eu

label="gui/$(id -u)/com.andy.quarterlyperf.node"

# Persistently opt out of launchd's automatic loading at future logins.
launchctl disable "$label"

if launchctl print "$label" >/dev/null 2>&1; then
    launchctl bootout "$label"
    echo "Stopped Quarterly Performance Node server and disabled future automatic starts."
else
    echo "Quarterly Performance Node server is stopped and future automatic starts are disabled."
fi
