#!/usr/bin/env bash
# Build the native reader (if needed) and launch the playground.
set -e
cd "$(dirname "$0")"
exec python3 server.py "$@"
