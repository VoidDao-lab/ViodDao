import chalk from 'chalk';
import { confirm, password } from '@inquirer/prompts';
import ora from 'ora';
import { setApiKey, isLoggedIn, getApiKey } from '../../config.js';

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/models';

async function validateApiKey(apiKey: string): Promise<boolean> {
  try {
    const response = await fetch(ANTHROPIC_API_URL, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
    });
    return response.status === 200;
  } catch {
    return false;
  }
}

export async function loginCommand(): Promise<void> {
  console.log(chalk.bold('\n  Claude Authentication\n'));

  if (isLoggedIn()) {
    const existing = getApiKey();
    const maskedKey = `sk-ant-...${existing.slice(-8)}`;
    console.log(chalk.yellow(`  You are already logged in (${maskedKey})`));

    const overwrite = await confirm({
      message: 'Do you want to log in with a different API key?',
      default: false,
    });

    if (!overwrite) {
      console.log(chalk.green('  Keeping existing credentials.\n'));
      return;
    }
  }

  console.log(
    chalk.dim(
      '  To obtain an API key, visit: https://console.anthropic.com/settings/keys\n'
    )
  );

  const apiKey = await password({
    message: 'Enter your Anthropic API key:',
    mask: '*',
    validate: (input: string) => {
      if (!input.trim()) return 'API key cannot be empty';
      if (!input.startsWith('sk-ant-')) return 'Invalid API key format (must start with sk-ant-)';
      if (input.length < 20) return 'API key appears too short';
      return true;
    },
  });

  const spinner = ora('Validating API key...').start();

  const valid = await validateApiKey(apiKey.trim());

  if (!valid) {
    spinner.fail(chalk.red('API key validation failed'));
    console.log(
      chalk.dim(
        '\n  Please check your API key and try again.\n' +
        '  If the issue persists, verify the key at https://console.anthropic.com/settings/keys\n'
      )
    );
    process.exit(1);
  }

  setApiKey(apiKey.trim());
  spinner.succeed(chalk.green('Logged in successfully'));
  console.log(chalk.dim(`\n  Credentials stored. Run ${chalk.white('claude auth status')} to verify.\n`));
}
