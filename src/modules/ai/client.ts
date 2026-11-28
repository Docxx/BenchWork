/**
 * Talking to the model through Anthropic's SDK. Requests go through the
 * module's own fetch, which only reaches the sites in its manifest. The SDK
 * is loaded the first time a question is asked, not when the app starts.
 */
import type { ModuleContext } from '@core/api';
import type { Send } from './conversation';

/** Retries a declined request on a fallback model the API chooses. */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** A plain-words reason for a failed request. */
export function explain(err: unknown, sdk: typeof import('@anthropic-ai/sdk')): Error {
  const { default: Anthropic } = sdk;
  if (err instanceof Anthropic.AuthenticationError) {
    return new Error('Anthropic did not accept the API key. Check it in the Assistant settings.');
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return new Error(
      'This API key is not allowed to use that model. Choose another in the Assistant settings.',
    );
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new Error('Anthropic is busy or the account has hit its limit. Try again in a minute.');
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new Error('Could not reach Anthropic. Check the internet connection.');
  }
  if (err instanceof Anthropic.APIError) {
    return new Error(`Anthropic returned an error (${String(err.status)}): ${err.message}`);
  }
  return err instanceof Error ? err : new Error(String(err));
}

export function sdkSender(ctx: ModuleContext): (key: string) => Send {
  return (key) => async (request, onText, signal) => {
    const sdk = await import('@anthropic-ai/sdk');
    const client = new sdk.default({
      apiKey: key,
      // The key is the person's own, typed on this device, and the app is
      // not a public web page, so calling the API from it directly is fine.
      dangerouslyAllowBrowser: true,
      fetch: (input, init) => ctx.web.fetch(input, init),
      maxRetries: 2,
    });
    try {
      const stream = client.beta.messages.stream(
        { ...request, betas: [FALLBACK_BETA], fallbacks: 'default' },
        { signal },
      );
      stream.on('text', onText);
      return await stream.finalMessage();
    } catch (err) {
      if (signal.aborted) throw err;
      throw explain(err, sdk);
    }
  };
}
