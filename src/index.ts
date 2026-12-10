import { createApp } from './app';
import { config } from './config';
import { stdoutSink } from './logs/sink';

const app = createApp(stdoutSink, config);

app.listen(config.port, () => {
    process.stdout.write(JSON.stringify({ level: 'info', message: `Server started`, port: config.port }) + '\n');
});
