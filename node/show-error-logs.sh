#!/bin/sh
set -eu

log_file="/Users/andy/Library/Logs/quarterlyperf-node-error.log"

if [ ! -e "$log_file" ]; then
    echo "Node error log does not exist: $log_file"
    exit 0
fi

exec vim "$log_file"
