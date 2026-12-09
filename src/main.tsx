import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AssistantPage } from './ui/AssistantPage'
import { AuditorPage } from './ui/AuditorPage'
import { createHttpGateway } from './ui/http-gateway'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found.')

// One page, two screens, chosen by the address: /auditor (with or without
// the slash) is the auditor, anything else the assistant staff are given
// (docs/adr/ADR-0009). Vite's dev and preview servers answer every such
// address with index.html, so both spellings reach this line.
const auditor = /^\/auditor\/?$/.test(window.location.pathname)
document.title = auditor ? 'Data-Flow Auditor' : 'Musterhandel Assistant'

// The page calls the two endpoints over HTTP. Who answers them is the server's
// choice (src/server/server-gateway.ts behind vite.config.ts), not the page's.
const gateway = createHttpGateway()
createRoot(root).render(
  <StrictMode>{auditor ? <AuditorPage gateway={gateway} /> : <AssistantPage gateway={gateway} />}</StrictMode>,
)
