type ProxyEnv = { ASSETS: Fetcher; API: Fetcher };

/** Forwards API calls to the API worker, so the browser only ever talks to one origin. */
export default {
  fetch(request, env) {
    if (new URL(request.url).pathname.startsWith("/api/")) {
      return env.API.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<ProxyEnv>;
