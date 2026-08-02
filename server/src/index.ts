import { createApp } from './app.js';

const PORT = Number(process.env.PORT ?? 4600);
createApp().listen(PORT, () => {
  console.log(`FeedLedger running at http://localhost:${PORT}`);
});
