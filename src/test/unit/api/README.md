# Public API surface tests

This folder checks the package's public type surface. `Facades.test.ts` assigns each service
to its facade interface from `src/lib/api-facades.ts`, so `npm run typecheck:test` fails when
a facade and its service drift apart. `DeadOptions.test.ts` uses `@ts-expect-error` to prove that options the crawl
never read stay out of the public types.

Add a check here when you add a facade interface or change a service's public shape.
