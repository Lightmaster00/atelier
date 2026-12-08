#!/bin/bash
# Démarre l'API/interface (Nitro) et le robot dans le même conteneur.
set -e

node .output/server/index.mjs &
nitro_pid=$!

# Le robot tourne en TypeScript via tsx (dépendance runtime).
# TODO : précompiler le robot au build pour retirer tsx de l'image finale.
./node_modules/.bin/tsx robot/index.ts &
robot_pid=$!

trap 'kill $nitro_pid $robot_pid 2>/dev/null' TERM INT
wait -n $nitro_pid $robot_pid