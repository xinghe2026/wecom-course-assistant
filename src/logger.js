export function createLogger(stream = process.stdout) {
  const stamp = () => new Date().toLocaleTimeString("zh-CN", { hour12: false });
  return {
    info: (...args) => stream.write(`[${stamp()}] ${args.join(" ")}\n`),
    warn: (...args) => stream.write(`[${stamp()}] WARN ${args.join(" ")}\n`),
    error: (...args) => stream.write(`[${stamp()}] ERROR ${args.join(" ")}\n`)
  };
}
