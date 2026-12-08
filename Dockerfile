# Squelette — un seul conteneur : interface Nuxt (Nitro) + robot de métadonnées.
# TODO : durcir (utilisateur non-root, image finale sans toolchain de build).
FROM node:22-bookworm-slim AS build

# better-sqlite3 est natif : toolchain de compilation nécessaire au build.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.output ./.output
COPY robot ./robot/
COPY shared ./shared/
COPY package.json tsconfig.json start.sh ./
RUN chmod +x start.sh

EXPOSE 3000
CMD ["/app/start.sh"]