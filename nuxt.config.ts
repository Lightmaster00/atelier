// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  nitro: {
    // API REST documentée (OpenAPI 3.1) dès la V1 : spec générée sur /_openapi.json.
    // Pas d'UI Scalar/Swagger : pas de dépendance CDN, la spec JSON suffit aux outils.
    experimental: { openAPI: true },
    openAPI: {
      route: '/_openapi.json',
      production: true,
      meta: {
        title: 'Atelier — API',
        description: "Bibliothèque 3D auto-hébergée : modèles, matières, imprimantes, historique.",
        version: '0.1.0',
      },
      ui: { scalar: false, swagger: false },
    },
  },
})