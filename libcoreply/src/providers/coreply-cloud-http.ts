import type { CoreplyContext } from "../context";
import { cloudHttpErrorSchema, cloudHttpRequestSchema, cloudHttpResponseSchema } from "./cloud-http-protocol";
import type { ProviderInstance } from "./instance";
import { StatefulSuggestionSession } from "./stateful-session";

export class CoreplyCloudHttpInstance implements ProviderInstance {
  private readonly cloudUrl: string | undefined;
  private readonly session = new StatefulSuggestionSession<string>();
  private readonly sessionAffinityId = crypto.randomUUID();
  private readonly pending = new Set<AbortController>();
  private disposed = false;

  constructor(cloudUrl: string | undefined) {
    this.cloudUrl = cloudUrl;
  }

  async request(contexts: CoreplyContext[], typing: string): Promise<string> {
    if (this.disposed) throw new Error("Cloud provider is closed.");
    if (!this.cloudUrl) throw new Error("Coreply Cloud URL is not configured.");
    const baseUrl = new URL(this.cloudUrl);
    if (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") {
      throw new Error("Coreply Cloud URL must use HTTP or HTTPS.");
    }
    return this.session.request(contexts, typing, async (history, requestInput) => {
      if (this.disposed) throw new Error("Cloud provider is closed.");
      const body = cloudHttpRequestSchema.parse({ sessionAffinityId: this.sessionAffinityId, history, requestInput });
      const controller = new AbortController();
      this.pending.add(controller);
      try {
        const options = {
          method: "POST",
          credentials: "include" as const,
          cache: "no-store" as const,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        };
        const response = await fetch(new URL("/api/suggestions", baseUrl), options);
        if (!response.ok) {
          if (response.status === 401) throw new Error("Couldn't authenticate with Coreply Cloud. Check your sign-in status.");
          const error = cloudHttpErrorSchema.safeParse(await response.json().catch(() => null));
          throw new Error(error.success ? error.data.error : `Coreply Cloud request failed with status ${response.status}.`);
        }
        const { suggestion } = cloudHttpResponseSchema.parse(await response.json());
        if (this.disposed) throw new Error("Cloud provider is closed.");
        return { text: suggestion, recordData: suggestion };
      } finally {
        this.pending.delete(controller);
      }
    });
  }

  dispose() {
    this.disposed = true;
    for (const controller of this.pending) controller.abort();
    this.pending.clear();
  }
}
