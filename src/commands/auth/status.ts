import chalk from 'chalk';
import { isLoggedIn, getApiKey, getLoggedInAt, getConfigPath } from '../../config.js';

export function statusCommand(): void {
  console.log(chalk.bold('\n  Claude Authentication Status\n'));

  if (!isLoggedIn()) {
    console.log(chalk.red('  Not logged in'));
    console.log(chalk.dim(`\n  Run ${chalk.white('claude auth login')} to authenticate.\n`));
    return;
  }

  const key = getApiKey();
  const maskedKey = `sk-ant-...${key.slice(-8)}`;
  const loggedInAt = getLoggedInAt();
  const configPath = getConfigPath();

  console.log(chalk.green('  Logged in'));
  console.log(`  API key: ${chalk.cyan(maskedKey)}`);
  if (loggedInAt) {
    console.log(`  Since:   ${chalk.cyan(new Date(loggedInAt).toLocaleString())}`);
  }
  console.log(chalk.dim(`\n  Config: ${configPath}\n`));
}
