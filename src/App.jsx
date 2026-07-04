import { useEffect, useState } from 'react'
import ObsidianSearch from './ObsidianSearch'

export default function App () {
  const [enterAction, setEnterAction] = useState(null)
  const [route, setRoute] = useState('')

  useEffect(() => {
    window.utools.onPluginEnter((action) => {
      setRoute(action.code)
      setEnterAction(action)
    })
    window.utools.onPluginOut(() => {
      setRoute('')
      setEnterAction(null)
    })
  }, [])

  if (route === 'obsidian-search') {
    return <ObsidianSearch enterAction={enterAction} />
  }

  return false
}
