// A tiny method + path router. Path params match UUIDs only, so a route can never
// be tricked into reading an arbitrary string as an ID.
const UUID = '([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})';

export function createRouter() {
  const routes = [];
  return {
    add(method, pattern, handler, options = {}) {
      const names = [];
      const source = pattern.replace(/:(\w+)/g, (_, name) => { names.push(name); return UUID; });
      routes.push({ method, pattern, regex: new RegExp(`^${source}$`), names, handler, options });
      return this;
    },
    // { route, params } on a match, { allowed } when only the method is wrong, or null.
    match(method, path) {
      const allowed = [];
      for (const route of routes) {
        const m = route.regex.exec(path);
        if (!m) continue;
        if (route.method !== method) { allowed.push(route.method); continue; }
        return { route, params: Object.fromEntries(route.names.map((n, i) => [n, m[i + 1]])) };
      }
      return allowed.length ? { allowed } : null;
    },
  };
}
