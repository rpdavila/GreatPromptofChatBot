import { useState } from 'react'
import type { Gateway } from '../shared/api'
import { AuditorTab } from './AuditorTab'
import { ChatTab } from './ChatTab'

type TabName = 'chat' | 'auditor'

const TABS: { name: TabName; label: string }[] = [
  { name: 'chat', label: 'Chat' },
  { name: 'auditor', label: 'Auditor' },
]

// The front end holds a Gateway and never knows which one: in the app the HTTP
// client of src/ui/http-gateway.ts, which reaches whatever Gateway the server
// holds (ADR-0002).
export function App({ gateway }: { gateway: Gateway }) {
  const [tab, setTab] = useState<TabName>('chat')

  // role="tab" promises the arrow keys: only the selected tab is in the Tab
  // order, and Left, Right, Home and End move between tabs.
  function moveTab(event: React.KeyboardEvent, index: number) {
    const last = TABS.length - 1
    const keys: Record<string, number> = {
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    }
    if (!Object.hasOwn(keys, event.key)) return
    const next = keys[event.key]
    event.preventDefault()
    setTab(TABS[next].name)
    document.getElementById(`tab-${TABS[next].name}`)?.focus()
  }

  return (
    <main className="shell">
      <header className="hero">
        <h1>Data-Flow Auditor</h1>
        <p>What staff sent to the company AI, measured against the company's own policy.</p>
      </header>

      <div className="tabs" role="tablist" aria-label="Chat or auditor">
        {TABS.map((choice, index) => (
          <button
            key={choice.name}
            type="button"
            role="tab"
            id={`tab-${choice.name}`}
            aria-selected={tab === choice.name}
            aria-controls={`panel-${choice.name}`}
            tabIndex={tab === choice.name ? 0 : -1}
            className={tab === choice.name ? 'tab tab-on' : 'tab'}
            onClick={() => setTab(choice.name)}
            onKeyDown={(event) => moveTab(event, index)}
          >
            {choice.label}
          </button>
        ))}
      </div>

      {/* Both panels stay mounted and the other one is hidden, so a
          conversation or a report survives a look at the other tab. */}
      <div role="tabpanel" id="panel-chat" aria-labelledby="tab-chat" hidden={tab !== 'chat'}>
        <ChatTab gateway={gateway} />
      </div>
      <div role="tabpanel" id="panel-auditor" aria-labelledby="tab-auditor" hidden={tab !== 'auditor'}>
        <AuditorTab gateway={gateway} />
      </div>
    </main>
  )
}
