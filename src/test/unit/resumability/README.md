# Resumability unit tests

This folder tests the storage backends under `src/lib/Resumability`. Each test writes to a
fresh temporary directory, so no state survives between tests.

Add a test here when a backend's on-disk format or its read path changes.
