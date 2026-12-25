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
# If the robot stops, it comes back: without it, new files are never filed and no picture is drawn.
supervise() {
  local wait=10 child started
  trap 'kill "$child" 2>/dev/null; exit 0' TERM INT
  while :; do
    started=$SECONDS
    $gentle ./node_modules/.bin/tsx robot/index.ts &
    child=$!
    wait "$child" || true
    # A robot that worked for a while starts again quickly; one that fails at once waits longer each time.
    if (( SECONDS - started > 600 )); then wait=10; elif (( wait < 600 )); then wait=$((wait * 2)); fi
    echo "[start] robot stopped — starting it again in ${wait}s (see logs above)." >&2
    sleep "$wait" &
    child=$!
    wait "$child" || true
  done
}
supervise &
robot_pid=$!

trap 'kill $nitro_pid $robot_pid 2>/dev/null' TERM INT

# The API/UI is the primary process: if it exits, the container stops.
# The web UI keeps serving while the robot restarts, so the user can fix settings
# from the browser.
status=0
wait $nitro_pid || status=$?

echo "[start] API/UI exited (code $status) — stopping the robot." >&2
kill $robot_pid 2>/dev/null || true

exit $status