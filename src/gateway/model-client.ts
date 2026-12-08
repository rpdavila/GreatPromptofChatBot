// The AI model the gateway forwards a message to. The gateway holds one of
// these and never knows whether it is the fake below or, later, Azure OpenAI
// (ADR-0004). A model that does not answer throws; the gateway answers that
// as upstream_unavailable.
export type ModelClient = {
  // The host a message is sent to, written into the event as `destination`
  // and judged by the approved_destinations check.
  destination: string
  send(message: string): Promise<string>
}

// Sends nothing anywhere. Its destination is under .invalid, a name reserved
// never to resolve (RFC 2606), so an event it caused never claims the text
// went to Azure, and an audit reports it as an unapproved destination.
export function createFakeModelClient(): ModelClient {
  return {
    destination: 'fake-model.invalid',
    send: (message) =>
      Promise.resolve(
        `This is the fake model: your message of ${message.length} characters was checked and recorded, and sent to no AI model.`,
      ),
  }
}
