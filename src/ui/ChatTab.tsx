import { useState } from 'react'
import type { Gateway } from '../shared/api'

type Turn = { sent: string; reply: string }

export function ChatTab({ gateway }: { gateway: Gateway }) {
  const [message, setMessage] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(event: React.FormEvent) {
    event.preventDefault()
    setSending(true)
    setError(null)
    const response = await gateway.chat({ message })
    setSending(false)
    if (!response.ok) {
      setError(response.message)
      return
    }
    // The sent text lives in this page while the tab is open and goes nowhere
    // else. The gateway checked it in memory and kept only the event
    // (docs/formats.md rule 1); nothing here writes it anywhere.
    setTurns((previous) => [...previous, { sent: message, reply: response.reply }])
    setMessage('')
  }

  return (
    <section className="tab-panel">
      <p className="aside">
        Messages go to the model through the company gateway. The gateway checks each one as it
        passes, records what kind of data it found, and keeps no copy of the text. You are signed in,
        so it knows who you are without being told.
      </p>

      <ol className="turns">
        {turns.map((turn, index) => (
          <li key={index}>
            <p className="turn-sent">{turn.sent}</p>
            <p className="turn-reply">{turn.reply}</p>
          </li>
        ))}
      </ol>

      <form className="chat-form" onSubmit={send}>
        <label htmlFor="message">Your message</label>
        <textarea
          id="message"
          rows={3}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        <button type="submit" disabled={sending}>
          {sending ? 'Sending...' : 'Send'}
        </button>
      </form>

      {error !== null && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
