# Resumability unit tests

This folder tests the storage backends under `src/lib/Resumability`. File tests write to a fresh
temporary directory; Redis and Postgres tests use in-memory clients. No state survives between tests.

Add a test here when a backend's on-disk format or its read path changes.
