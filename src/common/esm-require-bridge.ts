/**
 * Lets the CommonJS package `@nestjs/throttler` (6.x, CJS only: no ESM build exists) load in runtimes that cannot
 * `require()` ES modules.
 *
 * NestJS 12 ships `@nestjs/common` and `@nestjs/core` as ES modules only. The throttler loads them with `require()`,
 * which works only where Node's require(esm) is available. Vercel Functions reject it (ERR_REQUIRE_ESM from
 * throttler.decorator.js), so every invocation crashed before the app started.
 *
 * This module imports both packages as ES modules (no require(esm) involved) and registers those same module
 * namespaces in the documented CommonJS `require.cache`, under the exact file paths the throttler's `require()`
 * resolves to. The throttler then receives the very same module instances the rest of the app uses (one Reflector,
 * one set of decorators), and no ES module is ever require()d. Existing cache entries are never replaced.
 *
 * It must be imported before anything that loads `@nestjs/throttler` (first app import in main.ts).
 */
import { createRequire, Module } from 'node:module';
import * as nestCommon from '@nestjs/common';
import * as nestCore from '@nestjs/core';

/** Resolve exactly as the throttler does: from the throttler's own file, so hoisting/nesting cannot differ. */
const requireFromApp = createRequire(import.meta.url);
const requireFromThrottler = createRequire(requireFromApp.resolve('@nestjs/throttler'));

export const BRIDGED_ESM_PACKAGES = { '@nestjs/common': nestCommon, '@nestjs/core': nestCore } as const;

/** Returns the cache paths registered by this call (empty when they were already present). */
export function registerEsmRequireBridge(): string[] {
  const registered: string[] = [];
  for (const [id, namespace] of Object.entries(BRIDGED_ESM_PACKAGES)) {
    const filename = requireFromThrottler.resolve(id);
    if (requireFromThrottler.cache[filename]) continue;
    const entry = new Module(filename);
    entry.filename = filename;
    entry.exports = namespace;
    entry.loaded = true;
    requireFromThrottler.cache[filename] = entry;
    registered.push(filename);
  }
  return registered;
}

registerEsmRequireBridge();
