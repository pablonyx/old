import WebSocket from 'ws';

export interface EventEmitter {
  emit(event: string, data: any): void;
}

export class WebSocketEventEmitter implements EventEmitter {
  constructor(
    private ws: WebSocket | null,
    private logger: { debug: (msg: string, data?: any) => void; info: (msg: string, data?: any) => void }
  ) {}

  emit(event: string, data: any): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.logger.debug(`[EventEmitter] WebSocket not ready, dropping ${event} event`);
      return;
    }

    try {
      // Match the format expected by Studio: { event: 'type', ...data }
      const message = JSON.stringify({ event, ...data });
      this.ws.send(message);
      // Use info level for network and log events so they're always visible
      if (event === 'network' || event === 'log') {
        this.logger.info(`[EventEmitter] Sent ${event} event`, {
          dataKeys: Object.keys(data),
          messageLength: message.length
        });
      } else {
        this.logger.debug(`[EventEmitter] Sent ${event} event`, {
          dataKeys: Object.keys(data),
          messageLength: message.length
        });
      }
    } catch (error) {
      this.logger.debug(`[EventEmitter] Failed to send ${event} event`, { error });
    }
  }

  updateWebSocket(ws: WebSocket | null): void {
    this.ws = ws;
  }
}
