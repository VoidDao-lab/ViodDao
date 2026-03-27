import chalk from 'chalk';
import { confirm } from '@inquirer/prompts';
import { isLoggedIn, clearCredentials } from '../../config.js';

export async function logoutCommand(): Promise<void> {
  if (!isLoggedIn()) {
    console.log(chalk.yellow('\n  You are not currently logged in.\n'));
    return;
  }

  const confirmed = await confirm({
    message: 'Are you sure you want to log out?',
    default: false,
  });

  if (!confirmed) {
    console.log(chalk.dim('\n  Logout cancelled.\n'));
    return;
  }

  clearCredentials();
  console.log(chalk.green('\n  Logged out successfully.\n'));
}
