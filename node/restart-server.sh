#!/bin/sh
set -eu

label="gui/$(id -u)/com.andy.quarterlyperf.node"
launchctl kickstart -k "$label"
echo "Restarted Quarterly Performance Node server."
