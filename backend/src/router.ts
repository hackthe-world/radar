/**
 * A small pattern router.
 *
 * No dependency, because the routing table is a dozen entries and a library
 * would be more code than this file. Patterns use `:name` for a single segment;
 * matched values arrive as `params`.
 */

import type { Actor } from './auth.js';
import type { Env } from './env.js';
import { ApiError, notFound } from './lib/errors.js';
import type { LogContext } from './lib/log.js';

export interface RequestContext {
  request: Request;
  env: Env;
  ctx: ExecutionContext;
  url: URL;
  params: Record<string, string>;
  actor: Actor;
  log: LogContext;
  /** One timestamp per request so every row written shares it. */
  now: Date;
}

export type Handler = (context: RequestContext) => Promise<Response> | Response;

export type Method = 'GET' | 'POST' | 'DELETE' | 'PATCH' | 'PUT';

interface Route {
  method: Method;
  segments: string[];
  handler: Handler;
  /** The pattern as written, used by scripts/check-surfaces.mjs. */
  pattern: string;
}

export class Router {
  private readonly routes: Route[] = [];

  add(method: Method, pattern: string, handler: Handler): this {
    this.routes.push({
      method,
      pattern,
      segments: pattern.split('/').filter((segment) => segment.length > 0),
      handler,
    });
    return this;
  }

  get(pattern: string, handler: Handler): this {
    return this.add('GET', pattern, handler);
  }

  post(pattern: string, handler: Handler): this {
    return this.add('POST', pattern, handler);
  }

  patch(pattern: string, handler: Handler): this {
    return this.add('PATCH', pattern, handler);
  }

  delete(pattern: string, handler: Handler): this {
    return this.add('DELETE', pattern, handler);
  }

  /** Every registered pattern, for the surface-drift check. */
  patterns(): string[] {
    return this.routes.map((route) => `${route.method} ${route.pattern}`);
  }

  /**
   * Resolve a request to a handler.
   * Throws 404 when no path matches and 405 when only the method is wrong, so
   * the client can tell "wrong URL" from "wrong verb".
   */
  resolve(method: string, pathname: string): { handler: Handler; params: Record<string, string> } {
    const parts = pathname.split('/').filter((segment) => segment.length > 0);
    let pathMatched = false;

    for (const route of this.routes) {
      if (route.segments.length !== parts.length) continue;

      const params: Record<string, string> = {};
      let matches = true;
      for (let index = 0; index < route.segments.length; index += 1) {
        const expected = route.segments[index] as string;
        const actual = parts[index] as string;
        if (expected.startsWith(':')) {
          params[expected.slice(1)] = decodeURIComponent(actual);
        } else if (expected !== actual) {
          matches = false;
          break;
        }
      }
      if (!matches) continue;

      pathMatched = true;
      if (route.method === method) return { handler: route.handler, params };
    }

    // A matching path with the wrong verb is a 405, not a 404. Collapsing the
    // two would tell a client "this endpoint does not exist" when it does.
    if (pathMatched) {
      throw new ApiError('method_not_allowed', `${method} is not supported on this endpoint.`);
    }
    throw notFound('No such endpoint.');
  }
}
