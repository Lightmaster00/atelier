// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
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
        version: '0.1.0',
      },
      ui: { scalar: false, swagger: false },
    },
  },
})