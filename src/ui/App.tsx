import { useState } from 'react'
import type { Gateway } from '../shared/api'
import { AuditorTab } from './AuditorTab'
import { ChatTab } from './ChatTab'

type TabName = 'chat' | 'auditor'

const TABS: { name: TabName; label: string }[] = [
  { name: 'chat', label: 'Chat' },
  { name: 'auditor', label: 'Auditor' },
]

// The front end holds a Gateway and never knows which one: today the stand-in
// that answers from the example files, later the real endpoints (ADR-0002).
export function App({ gateway }: { gateway: Gateway }) {
  const [tab, setTab] = useState<TabName>('chat')

  return (
    <main className="shell">
      <header className="hero">
        <h1>Data-Flow Auditor</h1>
        <p>What staff sent to the company AI, measured against the company's own policy.</p>
      </header>

      <div className="tabs" role="tablist" aria-label="Chat or auditor">
        {TABS.map((choice) => (
          <button
            key={choice.name}
            type="button"
            role="tab"
            id={`tab-${choice.name}`}
            aria-selected={tab === choice.name}
            aria-controls={`panel-${choice.name}`}
            className={tab === choice.name ? 'tab tab-on' : 'tab'}
            onClick={() => setTab(choice.name)}
          >
            {choice.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'chat' ? <ChatTab gateway={gateway} /> : <AuditorTab gateway={gateway} />}
      </div>
    </main>
  )
}
