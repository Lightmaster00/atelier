/** Light mesh or picture made by the robot. */
export default defineEventHandler((event) => {
  const file = previewFile(getRouterParam(event, "key"))
  if (!file) throw createError({ statusCode: 404, statusMessage: "preview not found" })
  return sendPreview(event, file)
})
