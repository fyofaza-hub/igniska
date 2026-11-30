import { app } from './app.js';
import { config } from './config.js';
import { db, initDatabase } from './db/client.js';
import { createServer } from 'node:http';
import { attachMultiplayer } from './multiplayer/socket.js';

await initDatabase();
const server = createServer(app);
const { io, manager, emitFriendPairStatus } = attachMultiplayer(server);
app.locals.roomManager = manager;
app.locals.emitFriendPairStatus = emitFriendPairStatus;
server.listen(config.port, () => {
  console.log(`Quiz API listening on http://localhost:${config.port}`);
});
server.on('error', async error => {
  console.error('Server failed:', error.message);
  await db.$disconnect();
  process.exitCode = 1;
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    const timeout = setTimeout(() => process.exit(1), 10000).unref();
    manager.dispose();
    io.close(async () => {
      await db.$disconnect();
      clearTimeout(timeout);
    });
    server.closeIdleConnections();
  });
}
