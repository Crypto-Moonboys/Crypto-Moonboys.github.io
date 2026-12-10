// Attach the server credential only to requests for the canonical site.
export function publishedSiteFetch(env, fetchImpl = fetch) {
  const token = env?.MOONBOYS_SITE_READER_TOKEN;
  if (!token) return fetchImpl;
  return (url, init = {}) => {
    if (new URL(url).origin !== 'https://cryptomoonboys.com') return fetchImpl(url, init);
    const headers = new Headers(init.headers);
    headers.set('X-Moonboys-Site-Reader', token);
    const { cf, ...request } = init;
    return fetchImpl(url, { ...request, headers, redirect: 'manual', cache: 'no-store' });
  };
}
