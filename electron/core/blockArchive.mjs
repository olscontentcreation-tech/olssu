import { create, extract } from "tar"

// AppleDouble sidecars can be inside a tgz even when Finder and macOS tar hide them.
function blockFile(path, entry) {
  if (path.split(/[\\/]/).some(part => part.startsWith("._") || part === ".DS_Store" || part === "__MACOSX")) return false
  return entry.isDirectory ? entry.isDirectory() || entry.isFile() : ["File", "OldFile", "Directory"].includes(entry.type)
}

export function packBlock(file, cwd, root) {
  return create({ file, cwd, gzip: true, portable: true, filter: blockFile }, [root])
}

export function extractBlock(file, cwd) {
  return extract({ file, cwd, strict: true, filter: blockFile })
}
