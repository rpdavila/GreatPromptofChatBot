import { useEffect, useRef, useState } from 'react'
import type { Gateway } from '../shared/api'
import { callGateway } from './gateway-call'

type Turn = { sent: string; reply: string }

// The page staff are given: the company's AI assistant. It shows nothing of the
// auditor, which has its own page (docs/adr/ADR-0009).
export function AssistantPage({ gateway }: { gateway: Gateway }) {
  const [message, setMessage] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  // The message on its way, shown in the conversation until the reply comes.
  const [pending, setPending] = useState<string | null>(null)
  const sending = pending !== null
  const [error, setError] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)

  // The input stays at the bottom and the conversation scrolls above it, so
  // each new message is brought into view.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [turns, pending])

  async function send(event: React.FormEvent) {
    event.preventDefault()
    const sent = message
    setPending(sent)
    setMessage('')
    setError(null)
    const response = await callGateway(() => gateway.chat({ message: sent }))
    setPending(null)
    if (!response.ok) {
      // The text comes back to the box so it can be fixed and sent again,
      // unless something new was typed while waiting.
      setMessage((current) => (current === '' ? sent : current))
      setError(response.message)
      return
    }
    // The sent text lives in this page while it is open and goes nowhere
    // else. The gateway checked it in memory and kept only the event
    // (docs/formats.md rule 1); nothing here writes it anywhere.
    setTurns((previous) => [...previous, { sent, reply: response.reply }])
  }

  // Not while a reply is on its way: it would arrive in the new chat.
  function newChat() {
    setTurns([])
    setError(null)
  }

  return (
    <main className="assistant">
      <header className="assistant-bar">
        <div>
          <h1>Musterhandel Assistant</h1>
          <p>Internal, for Musterhandel staff</p>
        </div>
        <button type="button" className="new-chat" onClick={newChat} disabled={sending || turns.length === 0}>
          New chat
        </button>
      </header>

      <div className="conversation">
        {/* Polite, so a screen reader reads a new reply once it has finished
            what it was saying. */}
        <ol className="turns" aria-live="polite">
          <li>
            <p className="turn-greeting">Hello, I am the Musterhandel Assistant. How can I help?</p>
          </li>
          {turns.map((turn, index) => (
            <li key={index}>
              <p className="turn-sent">{turn.sent}</p>
              <p className="turn-reply">{turn.reply}</p>
            </li>
          ))}
          {pending !== null && (
            <li>
              <p className="turn-sent">{pending}</p>
              <p className="turn-reply turn-waiting">Waiting for the reply...</p>
            </li>
          )}
        </ol>
        <div ref={end} />
      </div>

      <form className="composer" onSubmit={send}>
        {/* Next to the box and the button, so a long conversation does not
            push it out of sight. */}
        {error !== null && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="composer-row">
          <label htmlFor="message" className="visually-hidden">
            Your message
          </label>
          <textarea
            id="message"
            rows={2}
            placeholder="Message the Musterhandel Assistant"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            // Enter sends and Shift+Enter starts a new line, as in most chats.
            // isComposing leaves Enter to an input method choosing characters.
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              if (!sending) event.currentTarget.form?.requestSubmit()
            }}
          />
          <button type="submit" disabled={sending}>
            {sending ? 'Sending...' : 'Send'}
          </button>
        </div>
        <p className="composer-notice">
          Messages pass through the Musterhandel gateway, which records who sent them and what kind of
          data they contain, never the text.
        </p>
      </form>
    </main>
  )
}
