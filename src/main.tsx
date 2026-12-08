import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import { createHttpGateway } from './ui/http-gateway'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found.')

// The page calls the two endpoints over HTTP. Who answers them is the server's
// choice (src/server/server-gateway.ts behind vite.config.ts), not the page's.
createRoot(root).render(
  <StrictMode>
    <App gateway={createHttpGateway()} />
  </StrictMode>,
)
