#!/bin/bash
# Starts the API/UI (Nitro) and the robot in the same container.
set -e

node .output/server/index.mjs &
nitro_pid=$!

# The robot runs as TypeScript through tsx (runtime dependency).
# TODO: precompile the robot at build time to drop tsx from the final image.
# Low priority: reading meshes must never slow the pages down.
gentle="nice -n 10"
command -v ionice >/dev/null && gentle="$gentle ionice -c 2 -n 7"
$gentle ./node_modules/.bin/tsx robot/index.ts &
robot_pid=$!

trap 'kill $nitro_pid $robot_pid 2>/dev/null' TERM INT

# The API/UI is the primary process: if it exits, the container stops.
# A robot exit (misconfiguration or crash) only logs a warning — the web UI
# must keep serving so the user can fix settings from the browser.
status=0
wait $nitro_pid || status=$?

if kill -0 $robot_pid 2>/dev/null; then
  echo "[start] API/UI exited (code $status) — stopping the robot." >&2
  kill $robot_pid 2>/dev/null || true
else
  echo "[start] robot exited while the API/UI is still running (see logs above)." >&2
fi

exit $status