import { startServer } from './serve.js';

// Dev entry point (`npm run dev`, via `tsx watch`). Deliberately does not require a
// client build to exist -- client/dist is absent during normal frontend development,
// and this must keep working exactly as before: API-only in that case (see
// hasClientBuild() in app.ts). The production entry point is start.ts.
startServer();
