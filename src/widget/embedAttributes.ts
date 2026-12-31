export interface EmbedAttributes {
  contentSrc?: string;
  lang?: string;
  /** Lets the widget's styles pass a page policy that allows styles only by nonce. */
  nonce?: string;
}

/**
 * Reads widget settings from the host's own script tag, e.g.
 * `<script type="module" src="widget.js" data-ai-chat-widget data-content-src="/kb.json" data-lang="pl">`.
 */
export const readEmbedAttributes = (root: ParentNode): EmbedAttributes => {
  const script = root.querySelector<HTMLScriptElement>("script[data-ai-chat-widget]");
  const attributes: EmbedAttributes = {};
  const contentSrc = script?.dataset.contentSrc?.trim();
  const lang = script?.dataset.lang?.trim();
  // The property: browsers hide the value of the attribute when the policy comes from a header.
  const nonce = script?.nonce;

  if (contentSrc) attributes.contentSrc = contentSrc;
  if (lang) attributes.lang = lang;
  if (nonce) attributes.nonce = nonce;
  return attributes;
};
