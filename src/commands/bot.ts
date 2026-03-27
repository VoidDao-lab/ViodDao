import { Command } from 'commander';
import { startBotServer } from '../bot/server.js';

export function createBotCommand(): Command {
  return new Command('bot')
    .description('Start the Feishu × Claude bot bridge server')
    .option('-p, --port <port>', 'HTTP port to listen on', '3000')
    .action((opts: { port: string }) => {
      const port = parseInt(opts.port, 10);
      if (isNaN(port) || port < 1 || port > 65535) {
        console.error('Invalid port number');
        process.exit(1);
      }
      startBotServer(port);
    });
}
