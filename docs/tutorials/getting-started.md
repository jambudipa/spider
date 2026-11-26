---
title: Crawl your first site with Spider
doc-type: tutorial
sources: [src/index.ts, src/lib/Spider/Spider.service.ts, src/lib/Config/SpiderConfig.service.ts, src/lib/PageData/PageData.ts, src/lib/Logging/SpiderEventSink.ts, src/lib/Robots/Robots.service.ts]
---

# Crawl your first site with Spider

> **TL;DR:** You run a tiny practice website on your own machine, then point Spider at it. You crawl one page, then follow links three levels deep, then watch robots.txt turn one page away. The whole lesson works offline and takes about fifteen minutes.

## What you will build

You will build a program, `crawl.ts`, that crawls a local practice site and prints one line for every page it finds:

```text
depth 0  200  http://127.0.0.1:4321/  "Home"
depth 1  200  http://127.0.0.1:4321/about  "About"
robots.txt refused http://127.0.0.1:4321/private/admin (disallowed-by-rule)
depth 1  200  http://127.0.0.1:4321/blog  "Blog"
...
```

The practice site runs on your machine, so every run gives the same result and no public site receives your traffic.

## Before you start

You need:

- Node.js 22.19 or later (or 24, or 26 and later), and npm 7 or later.
- Two terminal windows open in the same folder.
- `curl`, to check the practice site. A web browser also works.

## Step 1: Create the project

In the first terminal, create a folder and install Spider with the Effect version it is built for:

```bash
mkdir my-first-spider
cd my-first-spider
npm init -y
npm pkg set type=module
npm install @jambudipa/spider effect@4.0.0-rc.112
npm install -D tsx typescript @types/node
```

npm installs Spider's other peer dependencies (`cheerio`, `domhandler`, `tough-cookie` and `tslib`) for you. `tsx` runs TypeScript files directly, so you do not need a build step.

**Checkpoint:** `npm ls @jambudipa/spider effect` lists both packages and reports no errors.

## Step 2: Start the practice site

Create `site.ts`. It serves six small HTML pages that link to each other, plus a `robots.txt` that asks crawlers to keep out of `/private/`:

```typescript
import { createServer } from 'node:http';

const page = (title: string, links: ReadonlyArray<string>) =>
  `<!doctype html>
<html>
  <head>
    <title>${title}</title>
    <meta name="description" content="The ${title} page of the practice site">
  </head>
  <body>
    <h1>${title}</h1>
    ${links.map((href) => `<a href="${href}">${href}</a>`).join('\n    ')}
  </body>
</html>`;

const pages: Record<string, string> = {
  '/': page('Home', ['/about', '/blog', '/private/admin']),
  '/about': page('About', ['/']),
  '/blog': page('Blog', ['/blog/first-post', '/blog/second-post']),
  '/blog/first-post': page('First post', ['/blog']),
  '/blog/second-post': page('Second post', ['/blog', '/blog/missing-post']),
  '/private/admin': page('Admin', ['/']),
};

const server = createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;

  if (path === '/robots.txt') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('User-agent: *\nDisallow: /private/\n');
    return;
  }

  const body = pages[path];
  if (body === undefined) {
    res.writeHead(404, { 'content-type': 'text/html' });
    res.end(page('Not found', ['/']));
    return;
  }

  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(body);
});

server.listen(4321, '127.0.0.1', () => {
  console.log('Practice site running at http://127.0.0.1:4321/');
});
```

Start it in the first terminal, and leave it running:

```bash
npx tsx site.ts
```

You should see:

```text
Practice site running at http://127.0.0.1:4321/
```

**Checkpoint:** in the second terminal, run `curl http://127.0.0.1:4321/robots.txt`. You should see:

```text
User-agent: *
Disallow: /private/
```

Do all the remaining steps in the second terminal.

## Step 3: Crawl one page

Create `crawl.ts`:

```typescript
import {
  CrawlResult,
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSinkNoop,
  SpiderService,
} from '@jambudipa/spider';
import { Effect, Layer, Sink } from 'effect';

const printResult = Sink.forEach((result: CrawlResult) =>
  Effect.sync(() => {
    if (CrawlResult.isOk(result)) {
      const { url, title, statusCode } = result.pageData;
      console.log(`depth ${result.depth}  ${statusCode}  ${url}  "${title}"`);
    } else {
      console.log(`depth ${result.depth}  FAILED (${result.error.kind})  ${result.url}`);
    }
  })
);

const program = Effect.gen(function* () {
  const spider = yield* SpiderService;
  yield* spider.crawl('http://127.0.0.1:4321/', printResult);
  console.log('Crawl finished');
});

const config = makeSpiderConfig({
  maxPages: 1,
  requestDelayMs: 100,
  maxConcurrentWorkers: 1,
});

const spiderLayer = SpiderService.layer.pipe(
  Layer.provide(Layer.mergeAll(SpiderConfig.layerWith(config), SpiderEventSinkNoop))
);

Effect.runPromise(program.pipe(Effect.provide(spiderLayer)));
```

Three parts work together here:

- `printResult` is a sink. Spider hands it one `CrawlResult` for each page, and `CrawlResult.isOk` tells a fetched page from a failed one.
- `config` stops the crawl after one page, waits 100 ms before each request, and uses one worker so the output arrives in a fixed order.
- `spiderLayer` builds the spider from the configuration. `SpiderEventSinkNoop` discards the spider's progress events for now.

Run it:

```bash
npx tsx crawl.ts
```

You should see output like this. Your timestamp and fiber number will differ:

```text
[13:30:45.455] INFO (#12): domain 127.0.0.1 reached max pages limit: 1 {
  event: 'domain_max_pages_reached',
  domain: '127.0.0.1',
  currentPageCount: 1,
  maxPages: 1
}
depth 0  200  http://127.0.0.1:4321/  "Home"
Crawl finished
```

**Checkpoint:** the line `depth 0  200  http://127.0.0.1:4321/  "Home"` shows that Spider fetched the home page, got status 200, and read its title. The `INFO` block is Spider's own log line, telling you why it stopped.

## Step 4: Follow the links

Now let Spider follow links. In `crawl.ts`, replace `maxPages: 1,` with `maxDepth: 3,`:

<!-- snippet-check: context
{
  "before": [
    "import { makeSpiderConfig } from '@jambudipa/spider'"
  ]
}
-->
```typescript
const config = makeSpiderConfig({
  maxDepth: 3,
  requestDelayMs: 100,
  maxConcurrentWorkers: 1,
});
```

Run it again:

```bash
npx tsx crawl.ts
```

You should see:

```text
depth 0  200  http://127.0.0.1:4321/  "Home"
depth 1  200  http://127.0.0.1:4321/about  "About"
depth 1  200  http://127.0.0.1:4321/blog  "Blog"
depth 2  200  http://127.0.0.1:4321/blog/first-post  "First post"
depth 2  200  http://127.0.0.1:4321/blog/second-post  "Second post"
depth 3  404  http://127.0.0.1:4321/blog/missing-post  "Not found"
Crawl finished
```

**Checkpoint:** the depth counts the links Spider followed from the start page. Spider visited every page once, even though most pages link back to others. The broken link arrives as an ordinary result with status `404`, because a server that answers with an error page still answered.

One page is missing: the home page links to `/private/admin`, but it is not in the list.

## Step 5: See why a page was skipped

Spider reports what it decides while it crawls through progress events. Replace the no-op event sink with one that prints two kinds of event.

Change the import list to bring in `SpiderEventSink` instead of `SpiderEventSinkNoop`:

```typescript
import {
  CrawlResult,
  makeSpiderConfig,
  SpiderConfig,
  SpiderEventSink,
  SpiderService,
} from '@jambudipa/spider';
```

Add this event sink below `printResult`:

<!-- snippet-check: context
{
  "before": [
    "import { SpiderEventSink } from '@jambudipa/spider'",
    "import { Effect, Layer } from 'effect'"
  ]
}
-->
```typescript
const printEvents = Layer.succeed(SpiderEventSink, {
  emit: (event) =>
    Effect.sync(() => {
      switch (event._tag) {
        case 'RobotsBlocked':
          console.log(`robots.txt refused ${event.url} (${event.reason})`);
          break;
        case 'DomainComplete':
          console.log(`${event.domain} finished: ${event.reason}`);
          break;
      }
    }),
});
```

Then use it in `spiderLayer`:

<!-- snippet-check: context
{
  "before": [
    "import { SpiderConfig, SpiderService } from '@jambudipa/spider'",
    "import { Layer } from 'effect'",
    "import { makeSpiderConfig } from '@jambudipa/spider'",
    "declare const config: ReturnType<typeof makeSpiderConfig>",
    "import { SpiderEventSink } from '@jambudipa/spider'",
    "declare const printEvents: Layer.Layer<SpiderEventSink>"
  ]
}
-->
```typescript
const spiderLayer = SpiderService.layer.pipe(
  Layer.provide(Layer.mergeAll(SpiderConfig.layerWith(config), printEvents))
);
```

Run it again:

```bash
npx tsx crawl.ts
```

You should see:

```text
depth 0  200  http://127.0.0.1:4321/  "Home"
depth 1  200  http://127.0.0.1:4321/about  "About"
robots.txt refused http://127.0.0.1:4321/private/admin (disallowed-by-rule)
depth 1  200  http://127.0.0.1:4321/blog  "Blog"
depth 2  200  http://127.0.0.1:4321/blog/first-post  "First post"
depth 2  200  http://127.0.0.1:4321/blog/second-post  "Second post"
127.0.0.1 finished: queue_empty
depth 3  404  http://127.0.0.1:4321/blog/missing-post  "Not found"
Crawl finished
```

**Checkpoint:** the `robots.txt refused` line names the missing page and the reason, `disallowed-by-rule`. Spider read the practice site's `robots.txt`, found `Disallow: /private/`, and never requested the page. `queue_empty` says the crawl ended because no links were left to follow.

Events and results travel separately, so their lines can interleave. Here the `finished` line prints before the last result does.

## Step 6: Stop the practice site

In the first terminal, press `Ctrl+C` to stop the practice site. To run the lesson again, start it with `npx tsx site.ts` and rerun `crawl.ts`.

## What you learned

- A crawl is an Effect program: you get `SpiderService` from a layer built with `SpiderConfig.layerWith` and an event sink.
- Spider streams one `CrawlResult` per page into the sink you pass to `crawl`. Check it with `CrawlResult.isOk` before you read `pageData`.
- `maxPages` and `maxDepth` limit how far a crawl goes, and Spider visits each URL once.
- Spider obeys `robots.txt` by default, and `RobotsBlocked` events tell you what it refused and why.

## Next steps

- Pull structured data out of each page: [How to extract data](../how-to/data-extraction.md).
- Send events and Spider's logs to your own tools: [How to observe crawl events and logs](../how-to/observe-crawl-events-and-logs.md).
- Handle failed fetches and retries: [How to retry failed domains](../how-to/retry-failed-domains.md) and the [errors reference](../reference/errors.md).
- Look up every option you can pass to `makeSpiderConfig`: [Configuration reference](../reference/configuration.md).
- Understand how the pieces fit together: [Architecture](../explanation/architecture.md) and [Robots.txt: availability is not permission](../explanation/robots-availability-and-permission.md).
