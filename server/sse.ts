export interface SseClient {
  send(event: string, data: unknown): void;
  close(): void;
}

export class SseHub {
  private readonly clients = new Set<SseClient>();

  add(client: SseClient): () => void {
    this.clients.add(client);
    return () => {
      this.clients.delete(client);
    };
  }

  emit(event: string, payload: unknown): void {
    for (const client of this.clients) {
      try {
        client.send(event, payload);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  closeAll(): void {
    for (const client of this.clients) {
      try {
        client.close();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
  }
}
