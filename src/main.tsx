import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createStandInGateway } from './gateway/stand-in'
import { App } from './ui/App'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found.')

// The one place the front end learns which gateway it has. Part B swaps this
// for a client that calls the real endpoints; nothing else changes.
createRoot(root).render(
  <StrictMode>
    <App gateway={createStandInGateway()} />
  </StrictMode>,
)
