# Worker health

This folder holds a standalone monitor that records worker activity reported by its caller and reports workers that stop making progress. The crawl in `SpiderService` does not record into it; the spider runs its own inline worker-health checks. The monitor keeps this state separate from the spider configuration.

Start with `WorkerHealthMonitor.service.ts`. Use `WorkerHealthMonitor.WithThreshold` when an application needs a different inactivity threshold.

Call `recordActivity` when a worker starts or advances a fetch. Call `removeWorker` when the worker ends. Do not store crawl scheduling policy here.
