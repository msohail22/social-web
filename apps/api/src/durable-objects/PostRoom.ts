import { DurableObject } from "cloudflare:workers";
import type { Bindings } from "../types/bindings";

/** One hibernatable WebSocket room per post. Only the API Worker may publish events to it. */
export class PostRoom extends DurableObject<Bindings> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/publish") {
      const event = await request.json().catch(() => null);
      if (!event || typeof event !== "object" || !("type" in event) || (!("postId" in event) && !("conversationId" in event))) {
        return Response.json({ error: "Invalid realtime event." }, { status: 400 });
      }

      const message = JSON.stringify(event);
      let delivered = 0;
      for (const socket of this.ctx.getWebSockets()) {
        if (socket.readyState !== WebSocket.OPEN) continue;
        try {
          socket.send(message);
          delivered += 1;
        } catch {
          socket.close(1011, "Broadcast failed");
        }
      }
      return Response.json({ delivered });
    }

    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket upgrade required.", { status: 426 });
    }

    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // Clients may send heartbeats only. They cannot publish events to other subscribers.
    if (message === "ping") socket.send("pong");
    else socket.send(JSON.stringify({ type: "error", message: "Client messages are not accepted." }));
  }

  async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) {
      socket.close(code, reason);
    } else {
      socket.close();
    }
  }
}
