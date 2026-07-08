import { app } from './app.js';
import { env } from './config/index.js';

app.listen(env.port, () => {
  console.log(JSON.stringify({ level: 'info', message: `Server listening on port ${env.port}`, env: env.nodeEnv }));
});
