#!/bin/sh
set -eu

label="gui/$(id -u)/com.andy.quarterlyperf.node"

if launchctl print "$label" >/dev/null 2>&1; then
    launchctl bootout "$label"
    echo "Stopped Quarterly Performance Node server for this login session."
else
    echo "Quarterly Performance Node server is already stopped."
fi
