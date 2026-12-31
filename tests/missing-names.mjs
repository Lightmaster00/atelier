// Reads the output of vue-tsc and fails on names that do not exist: they crash the page at run time
// (0.8.2 shipped a “To print” page that never opened). Stricter type errors are only counted.
let text = ""
for await (const chunk of process.stdin) text += chunk
const errors = [...new Set(text.split("\n").filter((l) => /error TS\d+/.test(l)))]
const missing = errors.filter((l) => /error TS(2304|2552|2305|2307|2459|2460|2614|2724):/.test(l))
console.log(`${errors.length} type error(s), ${missing.length} missing name(s)`)
if (missing.length) { console.error(missing.join("\n")); process.exit(1) }
