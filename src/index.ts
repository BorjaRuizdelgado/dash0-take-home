import { createApp } from './app';
import { createMemoryKeyStore } from './auth/keyStore';
import { config } from './config';
import { stdoutSink } from './logs/sink';

const keyStore = createMemoryKeyStore(config.apiKeys);
const app = createApp(stdoutSink, { ...config, keyStore });

app.listen(config.port, () => {
    process.stdout.write(JSON.stringify({ level: 'info', message: `Server started`, port: config.port }) + '\n');
});
