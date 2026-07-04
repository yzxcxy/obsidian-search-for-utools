import { useState, useEffect, useRef, useCallback } from 'react'
import './index.css'

function useDebounce (value, delay) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

function getFileName (filePath) {
  const parts = filePath.split('/')
  return parts[parts.length - 1].replace(/\.md$/, '')
}

function getFolder (filePath) {
  const parts = filePath.split('/')
  parts.pop()
  return parts.join('/')
}

function groupByFile (contextLines) {
  const map = new Map()
  for (const item of contextLines) {
    if (!map.has(item.path)) {
      map.set(item.path, [])
    }
    map.get(item.path).push(item)
  }
  return Array.from(map.entries()).map(([path, lines]) => ({ path, lines }))
}

function highlightText (text, query) {
  if (!query || query.length === 0) return text
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`(${escaped})`, 'gi')
  const parts = text.split(regex)
  return parts.map((part, i) =>
    part.toLowerCase() === query.toLowerCase()
      ? <mark key={i} className='obs-search-highlight'>{part}</mark>
      : part
  )
}

export default function ObsidianSearch ({ enterAction }) {
  const [results, setResults] = useState([])
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [currentVault, setCurrentVault] = useState(null)
  const [vaults, setVaults] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [searchText, setSearchText] = useState('')
  const [showVaultPicker, setShowVaultPicker] = useState(false)
  const [expandedPaths, setExpandedPaths] = useState(new Set())
  const listRef = useRef(null)
  const hasSearched = useRef(false)

  const debouncedQuery = useDebounce(searchText, 300)

  useEffect(() => {
    const saved = window.utools.dbStorage.getItem('obsidian-search-vault')
    if (saved) setCurrentVault(saved)

    const vaultList = window.services.obsidianVaults()
    if (Array.isArray(vaultList)) {
      setVaults(vaultList)
    }

    window.utools.setSubInput(({ text }) => {
      setSearchText(text)
      setSelectedIndex(0)
      setExpandedPaths(new Set())
      setError(null)
      hasSearched.current = true
    }, '输入关键词搜索 Obsidian 笔记...')
  }, [])

  useEffect(() => {
    if (!enterAction) return
    if (enterAction.type === 'regex' && enterAction.payload) {
      setSearchText(enterAction.payload)
      window.utools.setSubInputValue(enterAction.payload)
    }
    if (enterAction.type === 'over' && enterAction.payload) {
      setSearchText(enterAction.payload)
      window.utools.setSubInputValue(enterAction.payload)
    }
  }, [enterAction])

  useEffect(() => {
    if (!debouncedQuery || debouncedQuery.trim().length === 0) {
      if (hasSearched.current) setResults([])
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)

    const result = window.services.obsidianSearchContext(debouncedQuery, currentVault)

    if (result?.error) {
      setError(result.error)
      setResults([])
      setLoading(false)
      return
    }

    if (Array.isArray(result)) {
      const grouped = groupByFile(result)
      setResults(grouped)
    } else {
      setResults([])
    }
    setLoading(false)
  }, [debouncedQuery, currentVault])

  const openNote = useCallback((filePath) => {
    const res = window.services.obsidianOpen(filePath, currentVault)
    if (res?.error) {
      setError(res.error)
    } else {
      window.utools.hideMainWindow()
      window.utools.outPlugin()
    }
  }, [currentVault])

  const toggleExpand = (filePath) => {
    setExpandedPaths(prev => {
      const next = new Set(prev)
      if (next.has(filePath)) {
        next.delete(filePath)
      } else {
        next.add(filePath)
      }
      return next
    })
  }

  // Collapse expanded item when cursor moves away
  const handleItemMouseLeave = useCallback((filePath) => {
    if (expandedPaths.has(filePath)) {
      setExpandedPaths(prev => {
        const next = new Set(prev)
        next.delete(filePath)
        return next
      })
    }
  }, [expandedPaths])

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (showVaultPicker) {
        if (e.key === 'Escape') {
          setShowVaultPicker(false)
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault()
          e.stopPropagation()
          setSelectedIndex(prev => Math.min(prev + 1, results.length - 1))
          setExpandedPaths(new Set())
          break
        case 'ArrowUp':
          e.preventDefault()
          e.stopPropagation()
          setSelectedIndex(prev => Math.max(prev - 1, 0))
          setExpandedPaths(new Set())
          break
        case 'Enter':
          e.preventDefault()
          e.stopPropagation()
          if (results[selectedIndex]) {
            const item = results[selectedIndex]
            if (e.ctrlKey || e.metaKey) {
              // Ctrl+Enter: always open
              openNote(item.path)
            } else if (expandedPaths.has(item.path)) {
              // Expanded: Enter opens the note
              openNote(item.path)
            } else {
              // Collapsed: Enter expands
              toggleExpand(item.path)
            }
          }
          break
        case 'Tab':
          e.preventDefault()
          e.stopPropagation()
          if (results[selectedIndex]) {
            toggleExpand(results[selectedIndex].path)
          }
          break
        case 'Escape':
          e.preventDefault()
          e.stopPropagation()
          if (expandedPaths.size > 0) {
            setExpandedPaths(new Set())
          } else {
            window.utools.outPlugin()
          }
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [results, selectedIndex, openNote, showVaultPicker, expandedPaths])

  useEffect(() => {
    if (listRef.current) {
      const selected = listRef.current.querySelector('.obs-search-item--selected')
      if (selected) {
        selected.scrollIntoView({ block: 'nearest' })
      }
    }
  }, [selectedIndex])

  const selectVault = (name) => {
    setCurrentVault(name === '__default' ? null : name)
    window.utools.dbStorage.setItem('obsidian-search-vault', name === '__default' ? null : name)
    setShowVaultPicker(false)
  }

  const matchCount = (item) => item.lines?.length || 0

  return (
    <div className='obs-search'>
      <div className='obs-search-header'>
        <button
          className='obs-search-vault-btn'
          onClick={() => setShowVaultPicker(!showVaultPicker)}
        >
          {currentVault || '默认 Vault'}
          <span className='obs-search-vault-arrow'>{showVaultPicker ? '▴' : '▾'}</span>
        </button>
      </div>

      {showVaultPicker && (
        <div className='obs-search-vault-picker'>
          <div
            className={`obs-search-vault-item ${!currentVault ? 'obs-search-item--selected' : ''}`}
            onClick={() => selectVault('__default')}
          >
            默认 Vault
          </div>
          {vaults.map(v => (
            <div
              key={v.name}
              className={`obs-search-vault-item ${currentVault === v.name ? 'obs-search-item--selected' : ''}`}
              onClick={() => selectVault(v.name)}
            >
              <span className='obs-search-vault-name'>{v.name}</span>
              {v.path && <span className='obs-search-vault-path'>{v.path}</span>}
            </div>
          ))}
        </div>
      )}

      <div className='obs-search-body'>
        {error && (
          <div className='obs-search-error'>{error}</div>
        )}

        {loading && (
          <div className='obs-search-loading'>搜索中...</div>
        )}

        {!loading && !error && searchText.trim().length === 0 && !hasSearched.current && (
          <div className='obs-search-empty'>
            <div className='obs-search-hint'>输入关键词开始搜索 Obsidian 笔记</div>
            <div className='obs-search-shortcuts'>
              <span>↑↓ 导航</span>
              <span>↵ 展开/打开</span>
              <span>Esc 关闭</span>
            </div>
          </div>
        )}

        {!loading && !error && searchText.trim().length > 0 && results.length === 0 && hasSearched.current && (
          <div className='obs-search-empty'>未找到匹配的笔记</div>
        )}

        {results.length > 0 && (
          <div className='obs-search-list' ref={listRef}>
            {results.map((item, index) => {
              const isExpanded = expandedPaths.has(item.path)
              return (
                  <div key={`${item.path}-${index}-${results.length}`} className='obs-search-file-group' onMouseLeave={() => handleItemMouseLeave(item.path)}>
                  <div
                    className={`obs-search-item ${index === selectedIndex ? 'obs-search-item--selected' : ''}`}
                    onClick={() => isExpanded ? openNote(item.path) : toggleExpand(item.path)}
                    onDoubleClick={() => openNote(item.path)}
                    onMouseEnter={() => setSelectedIndex(index)}
                  >
                    <span className={`obs-search-chevron ${isExpanded ? 'obs-search-chevron--open' : ''}`}>▸</span>
                    <div className='obs-search-item-main'>
                      <div className='obs-search-item-name'>{getFileName(item.path)}</div>
                      <div className='obs-search-item-path'>{getFolder(item.path)}</div>
                    </div>
                    <span className='obs-search-match-count'>{matchCount(item)} hits</span>
                  </div>
                  {isExpanded && (
                    <div className='obs-search-context-panel'>
                      {item.lines.map((line, li) => (
                        <div key={li} className='obs-search-context-line'>
                          {highlightText(line.context, debouncedQuery)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
