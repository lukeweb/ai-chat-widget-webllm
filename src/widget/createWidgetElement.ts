export interface WidgetElementDeps {
  loadContent: (src?: string) => Promise<void>;
  destroyEngine: () => Promise<void>;
}

/**
 * Extends the Vue-generated custom element with the page-level integration points:
 * - `content-src`: URL of the runtime content JSON, applied on connect and whenever it changes.
 *   The content service does not fetch a source again that is already loading or loaded;
 * - `destroy()`: explicit opt-in for hosts that want to clear the page's conversation and unload
 *   the page-wide model.
 * Removing the element from the DOM never does either by itself.
 */
export type WidgetBaseElement = new () => HTMLElement & {
  connectedCallback?(): void;
};

export const createWidgetElement = (
  Base: WidgetBaseElement,
  { loadContent, destroyEngine }: WidgetElementDeps
): CustomElementConstructor =>
  class WidgetElement extends Base {
    static get observedAttributes(): string[] {
      return ["content-src"];
    }

    connectedCallback(): void {
      super.connectedCallback?.();
      // A browser resets the scroll position of the list when the element is moved. Only the
      // element knows it; the component listens for this event (same name in ChatWidget.ce.vue).
      this.shadowRoot?.dispatchEvent(new Event("reconnected"));
      this.applyContentSource();
    }

    attributeChangedCallback(name: string): void {
      if (name === "content-src" && this.isConnected) this.applyContentSource();
    }

    /**
     * Removes the widget, clears the conversation of the page and unloads the model. Call only when
     * the page is done with the chat, or when the visitor logs out without a page reload.
     */
    destroy(): Promise<void> {
      this.remove();
      return destroyEngine();
    }

    private applyContentSource(): void {
      const src = this.getAttribute("content-src")?.trim();
      void loadContent(src || undefined);
    }
  };
