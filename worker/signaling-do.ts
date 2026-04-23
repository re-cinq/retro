// Durable Object that implements the y-webrtc signaling protocol as pub/sub
// over WebSocket. Connections subscribe to topics; publishes fan out to every
// subscriber of that topic. Same wire format as the reference y-webrtc server
// (node_modules/y-webrtc/bin/server.js) so the client code does not care
// whether signaling is served by the Node dev script or by this Worker.
//
// Hibernation: sockets are accepted with state.acceptWebSocket() and each
// connection's subscribed topics are stored in the socket's serialized
// attachment, so the DO can be evicted from memory between messages without
// losing state or closing connections. Idle rooms cost effectively nothing.

type SignalingMessage =
  | { type: 'subscribe'; topics?: unknown }
  | { type: 'unsubscribe'; topics?: unknown }
  | { type: 'publish'; topic?: unknown; [k: string]: unknown }
  | { type: 'ping' };

export class SignalingRoom {
  constructor(private state: DurableObjectState) {
    // Hibernation-aware auto-response for application-level pings: the
    // runtime answers on the DO's behalf so an idle DO stays asleep.
    this.state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(
        JSON.stringify({ type: 'ping' }),
        JSON.stringify({ type: 'pong' }),
      ),
    );
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): void {
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    let msg: SignalingMessage;
    try {
      msg = JSON.parse(text) as SignalingMessage;
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'subscribe': {
        if (!Array.isArray(msg.topics)) return;
        const subs = this.getSubs(ws);
        for (const t of msg.topics) if (typeof t === 'string') subs.add(t);
        this.setSubs(ws, subs);
        return;
      }
      case 'unsubscribe': {
        if (!Array.isArray(msg.topics)) return;
        const subs = this.getSubs(ws);
        for (const t of msg.topics) if (typeof t === 'string') subs.delete(t);
        this.setSubs(ws, subs);
        return;
      }
      case 'publish': {
        if (typeof msg.topic !== 'string') return;
        const receivers = this.subscribersOf(msg.topic);
        const out = JSON.stringify({ ...msg, clients: receivers.length });
        for (const r of receivers) {
          try {
            r.send(out);
          } catch {
            // peer socket already closing; runtime will reap it.
          }
        }
        return;
      }
      case 'ping': {
        // Reached only if the client sent something byte-different from the
        // canonical ping payload we registered with setWebSocketAutoResponse.
        try {
          ws.send(JSON.stringify({ type: 'pong' }));
        } catch {
          // closed
        }
        return;
      }
    }
  }

  webSocketClose(_ws: WebSocket): void {
    // Subscription state is stored on the socket's attachment and is evicted
    // with the socket; nothing to clean up explicitly.
  }

  private getSubs(ws: WebSocket): Set<string> {
    const attachment = ws.deserializeAttachment();
    return new Set(Array.isArray(attachment) ? (attachment as string[]) : []);
  }

  private setSubs(ws: WebSocket, subs: Set<string>): void {
    ws.serializeAttachment([...subs]);
  }

  private subscribersOf(topic: string): WebSocket[] {
    const out: WebSocket[] = [];
    for (const ws of this.state.getWebSockets()) {
      if (this.getSubs(ws).has(topic)) out.push(ws);
    }
    return out;
  }
}
