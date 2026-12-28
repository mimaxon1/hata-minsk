const { spawn } = require("node:child_process");
const opt = (s, d) =>
  process.argv.includes(s) ? process.argv[process.argv.indexOf(s) + 1] : d;
const child = spawn(
  "python3",
  [
    "-m",
    "http.server",
    opt("--port", "4173"),
    "--bind",
    opt("--host", "127.0.0.1"),
  ],
  { stdio: "inherit" },
);
process.on("SIGTERM", () => child.kill());
child.on("exit", (code) => process.exit(code || 0));
