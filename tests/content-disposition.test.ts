import { test } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import { contentDisposition } from "../shared/content-disposition"

test("plain ASCII names are kept as they are", () => {
  assert.equal(contentDisposition("benchy.stl"), `attachment; filename="benchy.stl"; filename*=UTF-8''benchy.stl`)
})

test("accents fall back to plain letters, the real name goes in filename*", () => {
  const h = contentDisposition("Dragon été.3mf")
  assert.match(h, /filename="Dragon ete\.3mf"/)
  assert.match(h, /filename\*=UTF-8''Dragon%20%C3%A9t%C3%A9\.3mf$/)
})

test("quotes and backslashes cannot end the quoted value", () => {
  assert.match(contentDisposition('a"b\\c.pdf'), /filename="a_b_c\.pdf"/)
})

test("inline type", () => {
  assert.match(contentDisposition("x.png", "inline"), /^inline; /)
})

test("Node accepts the header for a non-Latin name (it used to answer 500)", async () => {
  const server = http.createServer((_req, res) => {
    res.setHeader("content-disposition", contentDisposition("日本 模型.pdf"))
    res.end("ok")
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  const { port } = server.address() as { port: number }
  const res = await fetch(`http://127.0.0.1:${port}/`)
  server.close()
  assert.equal(res.status, 200)
  assert.match(res.headers.get("content-disposition") ?? "", /filename\*=UTF-8''%E6%97%A5%E6%9C%AC/)
})
