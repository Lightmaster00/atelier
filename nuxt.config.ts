// https://nuxt.com/docs/api/configuration/nuxt-config
import pkg from './package.json'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  css: ['@fontsource-variable/bricolage-grotesque/opsz.css', '~/assets/atelier.css'],
  app: { head: { title: 'Atelier', meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }], link: [{ rel: 'icon', href: '/favicon.ico', sizes: '32x32' }, { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }, { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }] } },
  nitro: {
    // Documented REST API (OpenAPI 3.1) from V1: spec generated at /_openapi.json.
    // No Scalar/Swagger UI: no CDN dependency, the JSON spec is enough for tooling.
    experimental: { openAPI: true },
    openAPI: {
      route: '/_openapi.json',
      production: true,
      meta: {
        title: 'Atelier — API',
        description: "Self-hosted 3D library: models, materials, printers, history.",
        version: pkg.version,
      },
      ui: { scalar: false, swagger: false },
    },
  },
})