// https://nuxt.com/docs/api/configuration/nuxt-config
import pkg from './package.json'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  css: ['@fontsource-variable/bricolage-grotesque/opsz.css', '~/assets/atelier.css'],
  // The number changes with the logo: browsers keep an icon for weeks.
  app: { head: { title: 'Atelier', meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }], link: [{ rel: 'icon', href: '/favicon.ico?v=2', sizes: '32x32' }, { rel: 'icon', href: '/favicon.svg?v=2', type: 'image/svg+xml' }, { rel: 'apple-touch-icon', href: '/apple-touch-icon.png?v=2' }] } },
  routeRules: { '/favicon.ico': { headers: { 'cache-control': 'no-cache' } } },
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