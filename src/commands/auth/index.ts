import { Command } from 'commander';
import { loginCommand } from './login.js';
import { statusCommand } from './status.js';
import { logoutCommand } from './logout.js';

export function createAuthCommand(): Command {
  const auth = new Command('auth').description('Manage authentication credentials');

  auth
    .command('login')
    .description('Log in with your Anthropic API key')
    .action(async () => {
      await loginCommand();
    });

  auth
    .command('status')
    .description('Show current authentication status')
    .action(() => {
      statusCommand();
    });

  auth
    .command('logout')
    .description('Log out and remove stored credentials')
    .action(async () => {
      await logoutCommand();
    });

  return auth;
}
