import { useState } from 'react'
import type { Gateway } from '../shared/api'
import { callGateway } from './gateway-call'

type Turn = { sent: string; reply: string }

export function ChatTab({ gateway }: { gateway: Gateway }) {
  const [message, setMessage] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  // The message on its way, shown in the conversation until the reply comes.
  const [pending, setPending] = useState<string | null>(null)
  const sending = pending !== null
  const [error, setError] = useState<string | null>(null)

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
    // The sent text lives in this page while the tab is open and goes nowhere
    // else. The gateway checked it in memory and kept only the event
    // (docs/formats.md rule 1); nothing here writes it anywhere.
    setTurns((previous) => [...previous, { sent, reply: response.reply }])
  }

  return (
    <section className="tab-panel">
      <p className="aside">
        Messages go to the model through the company gateway. The gateway checks each one as it
        passes, records what kind of data it found, and keeps no copy of the text. You are signed in,
        so it knows who you are without being told.
      </p>

      {/* Polite, so a screen reader reads a new reply once it has finished
          what it was saying. */}
      <ol className="turns" aria-live="polite">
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

      <form className="chat-form" onSubmit={send}>
        <label htmlFor="message">Your message</label>
        <textarea
          id="message"
          rows={3}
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
        {/* Next to the box and the button, so a long conversation does not
            push it out of sight. */}
        {error !== null && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={sending}>
          {sending ? 'Sending...' : 'Send'}
        </button>
      </form>
    </section>
  )
}
