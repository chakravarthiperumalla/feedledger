import { hasClientBuild } from './app.js';
import { startServer } from './serve.js';

// Production entry point, used by `npm start` (the shop PC's auto-start path). Unlike
// index.ts (the dev entry), this must never silently serve a blank page: if the client
// hasn't been built, fail loudly with the exact command to fix it, instead of Express
// falling through to a 404 for every page route.
//
// Database migrations are deliberately NOT run in here: the root "start" script chains
// `prisma migrate deploy` (server workspace) before invoking this file at all, so a
// migration failure stops the launch before any server process even starts, rather than
// this script needing to shell out to another process mid-startup.
if (!hasClientBuild()) {
  console.error(
    'FeedLedger cannot start: no client build was found at client/dist.\n' +
      'Run "npm run build" from the repository root, then try again.',
  );
  process.exit(1);
}

startServer();
