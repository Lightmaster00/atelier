#!/bin/bash
# Starts the API/UI (Nitro) and the robot in the same container.
set -e

node .output/server/index.mjs &
nitro_pid=$!

# The robot runs as TypeScript through tsx (runtime dependency).
# TODO: precompile the robot at build time to drop tsx from the final image.
./node_modules/.bin/tsx robot/index.ts &
robot_pid=$!

trap 'kill $nitro_pid $robot_pid 2>/dev/null' TERM INT
wait -n $nitro_pid $robot_pid