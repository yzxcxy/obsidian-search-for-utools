const fs = require('node:fs')
const path = require('node:path')
const { execSync } = require('node:child_process')
const os = require('node:os')

const OBSIDIAN_BIN = '/Applications/Obsidian.app/Contents/MacOS/obsidian'
const OBSIDIAN_CONFIG = path.join(os.homedir(), 'Library/Application Support/obsidian/obsidian.json')

const EXCLUDE_DIRS = ['.obsidian', '.trash', '.git', 'node_modules']

function isExcluded (filePath) {
  const parts = filePath.split(path.sep)
  return parts.some(p => EXCLUDE_DIRS.includes(p))
}

function getObsidianBin () {
  if (fs.existsSync(OBSIDIAN_BIN)) return OBSIDIAN_BIN
  // Try fallback in PATH
  try {
    const found = execSync('which obsidian 2>/dev/null', { encoding: 'utf-8' }).trim()
    if (found) return found
  } catch (e) { /* ignore */ }
  return 'obsidian'
}

function runObsidian (args, timeout) {
  const bin = getObsidianBin()
  const result = execSync(`"${bin}" ${args}`, { encoding: 'utf-8', timeout: timeout || 10000 })
  // Filter out CLI startup banner lines
  return result.split('\n').filter(line => {
    return !line.startsWith('202') &&
           !line.includes('Loading updated app package') &&
           !line.includes('Your Obsidian installer is out of date')
  }).join('\n')
}

function readVaults () {
  try {
    if (!fs.existsSync(OBSIDIAN_CONFIG)) return null
    const raw = fs.readFileSync(OBSIDIAN_CONFIG, { encoding: 'utf-8' })
    const config = JSON.parse(raw)
    if (!config.vaults) return null
    return Object.values(config.vaults).map(v => ({
      name: path.basename(v.path),
      path: v.path
    }))
  } catch (e) {
    return null
  }
}

window.services = {
  readFile (file) {
    return fs.readFileSync(file, { encoding: 'utf-8' })
  },

  writeTextFile (text) {
    const filePath = path.join(window.utools.getPath('downloads'), Date.now().toString() + '.txt')
    fs.writeFileSync(filePath, text, { encoding: 'utf-8' })
    return filePath
  },

  writeImageFile (base64Url) {
    const matchs = /^data:image\/([a-z]{1,20});base64,/i.exec(base64Url)
    if (!matchs) return
    const filePath = path.join(window.utools.getPath('downloads'), Date.now().toString() + '.' + matchs[1])
    fs.writeFileSync(filePath, base64Url.substring(matchs[0].length), { encoding: 'base64' })
    return filePath
  },

  obsidianSearch (query, vault) {
    try {
      let vaultPrefix = vault ? `vault="${vault}" ` : ''
      const output = runObsidian(`${vaultPrefix}search query="${query}" --format json --limit 30`)
      const lines = output.split('\n').filter(Boolean)
      const files = []
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue
        // JSON array format: the whole output is a JSON array
        if (trimmed.startsWith('[')) {
          try {
            const arr = JSON.parse(trimmed)
            for (const item of arr) {
              if (typeof item === 'string' && !isExcluded(item)) {
                files.push({ path: item })
              } else if (item && item.path && !isExcluded(item.path)) {
                files.push(item)
              }
            }
          } catch (e) { /* ignore parse error */ }
        } else if (trimmed.startsWith('"')) {
          // Quoted string line
          const p = trimmed.replace(/^"|"$/g, '').replace(/\\"/g, '"')
          if (!isExcluded(p)) files.push({ path: p })
        } else {
          if (!isExcluded(trimmed)) files.push({ path: trimmed })
        }
      }
      return files
    } catch (err) {
      if (err.message.includes('command not found') || err.message.includes('not found') || err.message.includes('ENOENT')) {
        return { error: '未找到 obsidian 命令，请确保已安装 Obsidian 并在设置 → 通用中启用 CLI' }
      }
      return { error: err.message }
    }
  },

  obsidianSearchContext (query, vault) {
    try {
      const vaultPrefix = vault ? `vault="${vault}" ` : ''
      const output = runObsidian(`${vaultPrefix}search:context query="${query}" --limit 100`)
      const lines = output.split('\n').filter(Boolean)
      const results = []
      for (const line of lines) {
        const colonIdx = line.indexOf(':')
        if (colonIdx === -1) continue
        const filePath = line.substring(0, colonIdx)
        if (isExcluded(filePath)) continue
        const afterPath = line.substring(colonIdx + 1)
        const secondColon = afterPath.indexOf(':')
        const context = secondColon >= 0 ? afterPath.substring(secondColon + 1).trim() : afterPath.trim()
        results.push({ path: filePath, context })
      }
      return results
    } catch (err) {
      if (err.message.includes('command not found') || err.message.includes('not found') || err.message.includes('ENOENT')) {
        return { error: '未找到 obsidian 命令' }
      }
      return { error: err.message }
    }
  },

  obsidianOpen (filePath, vault) {
    try {
      if (process.platform === 'darwin') {
        let uri
        if (vault) {
          uri = `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(filePath)}`
        } else {
          uri = `obsidian://open?file=${encodeURIComponent(filePath)}`
        }
        execSync(`open "${uri}"`, { encoding: 'utf-8', timeout: 5000 })
        return true
      }
      let vaultPrefix = vault ? `vault="${vault}" ` : ''
      runObsidian(`${vaultPrefix}open path="${filePath}"`, 5000)
      return true
    } catch (err) {
      return { error: err.message }
    }
  },

  obsidianVaults () {
    // Read from obsidian.json directly for accurate paths
    const vaults = readVaults()
    if (vaults && vaults.length > 0) return vaults
    // Fallback: try vaults command (name only, no paths)
    try {
      const output = runObsidian('vaults')
      return output.split('\n').filter(Boolean).map(line => ({
        name: line.trim(),
        path: ''
      }))
    } catch (err) {
      return { error: err.message }
    }
  },

  obsidianVaultInfo (vault) {
    try {
      let vaultPrefix = vault ? `vault="${vault}" ` : ''
      return runObsidian(`${vaultPrefix}vault`, 5000).trim()
    } catch (err) {
      return { error: err.message }
    }
  }
}
