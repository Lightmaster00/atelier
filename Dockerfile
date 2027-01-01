# Single container: Nuxt UI (Nitro) + metadata robot.
# TODO: harden (non-root user, final image without the build toolchain).
FROM node:22-bookworm-slim AS build

# better-sqlite3 is native: a compile toolchain is needed at build time.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# The very versions the tests ran with: a broken release somewhere must not end up in the image.
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
# bsdtar opens the .zip, .7z and .rar files dropped into the library.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libarchive-tools \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
# Defaults matching the standard container mounts (Unraid template, docker-compose):
# mounting the volumes is enough, no extra environment variable required.
ENV ATELIER_LIBRARY_PATH=/data/library/parts \
    ATELIER_ARRIVEE_PATH=/data/library/arrivee \
    ATELIER_APPDATA=/data/appdata
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.output ./.output
COPY robot ./robot/
COPY shared ./shared/
COPY package.json tsconfig.json start.sh ./
RUN chmod +x start.sh

EXPOSE 3000
CMD ["/app/start.sh"]