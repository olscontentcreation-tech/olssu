import { stripVTControlCharacters } from "node:util"

export function deployArgs(first, name, local) {
  return ["workers", "deploy", "--no-git", "--yes", ...(local ? ["--local-build"] : []), ...(first ? ["--name", name] : [])]
}

export function deployReport({ out, err, code }, local) {
  const lines = stripVTControlCharacters([out, err].join("\n"))
    .split(/[\r\n]+/).map(s => s.trim()).filter(s => s && !/^hint:/i.test(s))
    .filter(s => !/authorization|bearer |access.token|password|secret[=:]|cookie:|_authToken/i.test(s))
    .map(s => s.replace(/https?:\/\/\S+/gi, "[link]").replace(/(?:ntn|ntt|secret)_[\w-]+/gi, "[token]")
      .replace(/(?:[a-z]:\\Users\\|\/Users\/|\/home\/)[^\\/]+/gi, "[home]").slice(0, 350))
  const errors = lines.filter(s => /error|failed|invalid|denied|cannot|missing|not found|exception|caused by/i.test(s))
  const details = [...new Set([...errors.slice(0, 4), ...errors.slice(-4), ...lines.slice(-5)])]
  return "Deployment failed (" + (local ? "local build" : "Notion build") + ", exit " + code + ").\n" +
    (details.join("\n").slice(0, 2200) || "Notion returned no error details.")
}
