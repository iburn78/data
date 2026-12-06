#!/bin/sh
set -eu

log_file="/Users/andy/Library/Logs/quarterlyperf-node.log"

if [ ! -e "$log_file" ]; then
    echo "Node log does not exist yet: $log_file"
    exit 0
fi

exec tail -n 100 -f "$log_file"
